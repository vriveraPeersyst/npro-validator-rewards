const cron = require('node-cron');
const logger = require('../utils/logger');

class EpochMonitor {
    constructor(nearApi, rewardTracker, config) {
        this.nearApi = nearApi;
        this.rewardTracker = rewardTracker;
        this.config = config;
        this.currentEpochId = null;
        this.isMonitoring = false;
        this.cronJob = null;
    }

    async initialize() {
        try {
            const epochInfo = await this.nearApi.getCurrentEpochInfo();
            this.currentEpochId = epochInfo.currentEpochId;
            logger.info(`EpochMonitor initialized. Current epoch: ${this.currentEpochId}`);
        } catch (error) {
            logger.error('Failed to initialize EpochMonitor:', error);
            throw error;
        }
    }

    startMonitoring() {
        if (this.isMonitoring) {
            logger.warn('EpochMonitor is already monitoring');
            return;
        }

        const intervalMinutes = this.config.checkIntervalMinutes || 60;
        const cronPattern = `*/${intervalMinutes} * * * *`;

        this.cronJob = cron.schedule(cronPattern, async () => {
            await this.checkEpochChanges();
        }, {
            scheduled: false
        });

        this.cronJob.start();
        this.isMonitoring = true;
        
        logger.info(`Started epoch monitoring with ${intervalMinutes} minute intervals`);
        
        // Run initial check
        setImmediate(() => this.checkEpochChanges());
    }

    stopMonitoring() {
        if (this.cronJob) {
            this.cronJob.stop();
            this.cronJob = null;
        }
        this.isMonitoring = false;
        logger.info('Stopped epoch monitoring');
    }

    async checkEpochChanges() {
        try {
            logger.debug('Checking for epoch changes...');
            
            const epochInfo = await this.nearApi.getCurrentEpochInfo();
            
            // Check if we've moved to a new epoch
            if (epochInfo.currentEpochId !== this.currentEpochId) {
                logger.info(`New epoch detected: ${epochInfo.currentEpochId} (previous: ${this.currentEpochId})`);
                
                await this.handleEpochChange(epochInfo);
                this.currentEpochId = epochInfo.currentEpochId;
            }

            // Always check for rewards regardless of epoch changes
            await this.rewardTracker.checkForNewRewards();

        } catch (error) {
            logger.error('Failed to check epoch changes:', error);
        }
    }

    async handleEpochChange(newEpochInfo) {
        try {
            logger.epoch(`Handling epoch change to ${newEpochInfo.currentEpochId}`);
            
            // Capture balance snapshot at epoch transition
            await this.rewardTracker.captureBalanceSnapshot(
                newEpochInfo.currentEpochId, 
                'epoch_change'
            );

            // Get validator information for the new epoch
            const validatorInfo = await this.nearApi.getValidatorInfo(
                newEpochInfo.currentEpochId,
                this.config.validatorAccount
            );

            // Log validator status
            if (validatorInfo.current) {
                logger.validator(`Validator ${this.config.validatorAccount} is ACTIVE in epoch ${newEpochInfo.currentEpochId}`);
                logger.validator(`Validator stake: ${this.nearApi.formatNearAmount(validatorInfo.current.stake)} NEAR`);
                
                // Check for performance metrics if available
                if (validatorInfo.current.num_expected_blocks !== undefined) {
                    const blockPerf = validatorInfo.current.num_expected_blocks > 0 ? 
                        (validatorInfo.current.num_produced_blocks / validatorInfo.current.num_expected_blocks * 100) : 0;
                    const chunkPerf = validatorInfo.current.num_expected_chunks > 0 ? 
                        (validatorInfo.current.num_produced_chunks / validatorInfo.current.num_expected_chunks * 100) : 0;
                    
                    logger.performance(`Block production: ${blockPerf.toFixed(2)}% (${validatorInfo.current.num_produced_blocks}/${validatorInfo.current.num_expected_blocks})`);
                    logger.performance(`Chunk production: ${chunkPerf.toFixed(2)}% (${validatorInfo.current.num_produced_chunks}/${validatorInfo.current.num_expected_chunks})`);
                }
            } else {
                logger.warn(`Validator ${this.config.validatorAccount} is NOT active in epoch ${newEpochInfo.currentEpochId}`);
                
                // Record this as a potential missed reward period
                await this.rewardTracker.recordMissedReward({
                    epochId: newEpochInfo.currentEpochId,
                    epochHeight: newEpochInfo.currentBlockHeight,
                    timestamp: new Date().toISOString(),
                    missedAmount: '0', // Cannot calculate without stake info
                    missedAmountNear: '0',
                    validatorStake: '0',
                    stakedBalanceBefore: 'unknown',
                    stakedBalanceAfter: 'unknown',
                    reason: 'Validator not active in epoch - offline period',
                    calculationMethod: 'inactive_validator'
                });
            }

            // Check if validator will be active in next epoch
            if (validatorInfo.next) {
                logger.info(`✅ Validator ${this.config.validatorAccount} will be active in next epoch`);
                logger.info(`Next epoch stake: ${this.nearApi.formatNearAmount(validatorInfo.next.stake)} NEAR`);
            } else {
                logger.warn(`⚠️ Validator ${this.config.validatorAccount} will NOT be active in next epoch`);
            }

            // Generate epoch summary
            await this.generateEpochSummary(newEpochInfo, validatorInfo);

        } catch (error) {
            logger.error('Failed to handle epoch change:', error);
        }
    }

    async generateEpochSummary(epochInfo, validatorInfo) {
        try {
            const summary = {
                epochId: epochInfo.currentEpochId,
                blockHeight: epochInfo.currentBlockHeight,
                timestamp: new Date().toISOString(),
                validatorStatus: {
                    isActive: !!validatorInfo.current,
                    willBeActive: !!validatorInfo.next,
                    stake: validatorInfo.current ? validatorInfo.current.stake : '0',
                    stakeFormatted: validatorInfo.current ? 
                        this.nearApi.formatNearAmount(validatorInfo.current.stake) : '0'
                }
            };

            if (validatorInfo.current) {
                summary.performance = {
                    expectedBlocks: validatorInfo.current.num_expected_blocks || 0,
                    producedBlocks: validatorInfo.current.num_produced_blocks || 0,
                    expectedChunks: validatorInfo.current.num_expected_chunks || 0,
                    producedChunks: validatorInfo.current.num_produced_chunks || 0,
                    blockPerformance: validatorInfo.current.num_expected_blocks > 0 ? 
                        (validatorInfo.current.num_produced_blocks / validatorInfo.current.num_expected_blocks) * 100 : 0,
                    chunkPerformance: validatorInfo.current.num_expected_chunks > 0 ? 
                        (validatorInfo.current.num_produced_chunks / validatorInfo.current.num_expected_chunks) * 100 : 0
                };
            }

            logger.info('Epoch Summary:', JSON.stringify(summary, null, 2));
            return summary;

        } catch (error) {
            logger.error('Failed to generate epoch summary:', error);
            return null;
        }
    }

    async getValidatorPerformanceHistory(epochCount = 10) {
        try {
            const currentEpochInfo = await this.nearApi.getCurrentEpochInfo();
            const performance = [];

            // This is a simplified version - in reality, you'd need to track
            // historical epoch IDs and query each one
            logger.info(`Getting validator performance history for last ${epochCount} epochs`);
            
            // For now, just return current epoch performance
            const validatorInfo = await this.nearApi.getValidatorInfo(
                currentEpochInfo.currentEpochId,
                this.config.validatorAccount
            );

            if (validatorInfo.current) {
                performance.push({
                    epochId: currentEpochInfo.currentEpochId,
                    blockHeight: currentEpochInfo.currentBlockHeight,
                    stake: validatorInfo.current.stake,
                    expectedBlocks: validatorInfo.current.num_expected_blocks || 0,
                    producedBlocks: validatorInfo.current.num_produced_blocks || 0,
                    expectedChunks: validatorInfo.current.num_expected_chunks || 0,
                    producedChunks: validatorInfo.current.num_produced_chunks || 0,
                    timestamp: new Date().toISOString()
                });
            }

            return performance;

        } catch (error) {
            logger.error('Failed to get validator performance history:', error);
            return [];
        }
    }

    isActive() {
        return this.isMonitoring;
    }

    getCurrentEpochId() {
        return this.currentEpochId;
    }

    async forceCheck() {
        logger.info('Forcing epoch and rewards check...');
        await this.checkEpochChanges();
    }
}

module.exports = EpochMonitor;