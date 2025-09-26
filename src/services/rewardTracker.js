const Big = require('big.js');
const fs = require('fs').promises;
const path = require('path');
const logger = require('../utils/logger');
const { calculateRewardAmount, calculateMissedReward } = require('../utils/calculations');

class RewardTracker {
    constructor(nearApi, config) {
        this.nearApi = nearApi;
        this.config = config;
        this.rewardsDataPath = path.join(__dirname, '../../data/rewards.json');
        this.missedRewardsDataPath = path.join(__dirname, '../../data/missed_rewards.json');
        this.rewards = [];
        this.missedRewards = [];
        this.lastCheckedEpoch = null;
    }

    async initialize() {
        try {
            await this.loadExistingData();
            logger.info('RewardTracker initialized successfully');
        } catch (error) {
            logger.error('Failed to initialize RewardTracker:', error);
            throw error;
        }
    }

    async loadExistingData() {
        try {
            // Load rewards data
            try {
                const rewardsData = await fs.readFile(this.rewardsDataPath, 'utf8');
                this.rewards = JSON.parse(rewardsData);
                logger.info(`Loaded ${this.rewards.length} existing reward records`);
            } catch (error) {
                if (error.code !== 'ENOENT') {
                    throw error;
                }
                this.rewards = [];
                logger.info('No existing rewards data found, starting fresh');
            }

            // Load missed rewards data
            try {
                const missedRewardsData = await fs.readFile(this.missedRewardsDataPath, 'utf8');
                this.missedRewards = JSON.parse(missedRewardsData);
                logger.info(`Loaded ${this.missedRewards.length} missed reward records`);
            } catch (error) {
                if (error.code !== 'ENOENT') {
                    throw error;
                }
                this.missedRewards = [];
                logger.info('No existing missed rewards data found, starting fresh');
            }

            // Set last checked epoch
            if (this.rewards.length > 0) {
                const sortedRewards = this.rewards.sort((a, b) => 
                    parseInt(b.epochHeight) - parseInt(a.epochHeight)
                );
                this.lastCheckedEpoch = sortedRewards[0].epochId;
            }

        } catch (error) {
            logger.error('Failed to load existing data:', error);
            throw error;
        }
    }

    async saveData() {
        try {
            // Ensure data directory exists
            await fs.mkdir(path.dirname(this.rewardsDataPath), { recursive: true });
            
            // Save rewards data
            await fs.writeFile(
                this.rewardsDataPath, 
                JSON.stringify(this.rewards, null, 2)
            );
            
            // Save missed rewards data
            await fs.writeFile(
                this.missedRewardsDataPath, 
                JSON.stringify(this.missedRewards, null, 2)
            );

            logger.info('Data saved successfully');
        } catch (error) {
            logger.error('Failed to save data:', error);
            throw error;
        }
    }

    async checkForNewRewards() {
        try {
            logger.info('Checking for new rewards...');

            const currentEpochInfo = await this.nearApi.getCurrentEpochInfo();
            const validatorInfo = await this.nearApi.getValidatorInfo(
                currentEpochInfo.currentEpochId,
                this.config.validatorAccount
            );

            // Get current account balance (focus on staked balance for rewards)
            const currentBalance = await this.nearApi.getAccountBalance(this.config.rewardsAccount);
            
            // Get previous balance for comparison
            const previousBalance = this.getLastRecordedBalance();
            
            logger.debug('Balance comparison:', {
                currentStaked: currentBalance.staked,
                previousStaked: previousBalance ? previousBalance.staked : 'none',
                currentTotal: currentBalance.total,
                previousTotal: previousBalance ? previousBalance.total : 'none'
            });

            // Track earned rewards: Check if staked balance increased
            if (previousBalance && new Big(currentBalance.staked).gt(new Big(previousBalance.staked))) {
                const rewardAmount = new Big(currentBalance.staked)
                    .minus(new Big(previousBalance.staked));
                
                await this.recordReward({
                    epochId: currentEpochInfo.currentEpochId,
                    epochHeight: currentEpochInfo.currentBlockHeight,
                    timestamp: new Date().toISOString(),
                    rewardAmount: rewardAmount.toString(),
                    rewardAmountNear: this.nearApi.formatNearAmount(rewardAmount.toString()),
                    accountBalance: currentBalance,
                    validatorInfo: validatorInfo.current || validatorInfo.next,
                    blockHeight: currentEpochInfo.currentBlockHeight,
                    rewardType: 'staking_reward'
                });
                
                logger.reward(`New staking reward detected: ${this.nearApi.formatNearAmount(rewardAmount.toString())} NEAR`);
                return true;
            }

            // Track missed rewards: Check if validator was active but staked balance didn't increase
            await this.checkForMissedRewards(currentEpochInfo, validatorInfo, currentBalance, previousBalance);

            return false;
        } catch (error) {
            logger.error('Failed to check for new rewards:', error);
            throw error;
        }
    }

    async checkForMissedRewards(epochInfo, validatorInfo, currentBalance, previousBalance) {
        try {
            // Only check for missed rewards if we have previous balance data
            if (!previousBalance) {
                logger.debug('No previous balance data, skipping missed rewards check');
                return;
            }

            const currentStaked = new Big(currentBalance.staked);
            const previousStaked = new Big(previousBalance.staked);

            // Case 1: Validator was active in previous epoch but staked balance didn't increase
            if (validatorInfo.current || validatorInfo.next) {
                // Check if staked balance remained the same (indicating missed rewards)
                if (currentStaked.eq(previousStaked)) {
                    logger.warn('Staked balance unchanged - potential missed rewards detected');
                    
                    // Get validator stake from previous epoch to calculate missed amount
                    const validatorStake = validatorInfo.current ? 
                        validatorInfo.current.stake : 
                        validatorInfo.next.stake;

                    if (validatorStake) {
                        const missedRewardAmount = await this.calculateMissedRewardForEpoch(
                            validatorStake,
                            epochInfo.currentEpochId
                        );

                        await this.recordMissedReward({
                            epochId: epochInfo.currentEpochId,
                            epochHeight: epochInfo.currentBlockHeight,
                            timestamp: new Date().toISOString(),
                            missedAmount: missedRewardAmount.toString(),
                            missedAmountNear: this.nearApi.formatNearAmount(missedRewardAmount.toString()),
                            validatorStake: validatorStake,
                            stakedBalanceBefore: previousBalance.staked,
                            stakedBalanceAfter: currentBalance.staked,
                            reason: 'Staked balance unchanged despite validator being active',
                            calculationMethod: 'apy_based'
                        });

                        logger.missed(`Missed reward calculated: ${this.nearApi.formatNearAmount(missedRewardAmount.toString())} NEAR for epoch ${epochInfo.currentEpochId}`);
                    }
                }
            } else {
                // Case 2: Validator not active in current epoch
                logger.warn(`Validator ${this.config.validatorAccount} not active in current epoch`);
                
                // If validator was active in previous epoch but not current, calculate missed rewards
                // This would require historical epoch data - for now, record as inactive period
                await this.recordMissedReward({
                    epochId: epochInfo.currentEpochId,
                    epochHeight: epochInfo.currentBlockHeight,
                    timestamp: new Date().toISOString(),
                    missedAmount: '0', // Cannot calculate without previous validator stake
                    missedAmountNear: '0',
                    validatorStake: '0',
                    stakedBalanceBefore: previousBalance.staked,
                    stakedBalanceAfter: currentBalance.staked,
                    reason: 'Validator not active in current epoch',
                    calculationMethod: 'inactive_period'
                });
            }

        } catch (error) {
            logger.error('Failed to check for missed rewards:', error);
        }
    }

    async calculateMissedRewardForEpoch(validatorStake, epochId) {
        try {
            // NEAR Protocol approximate APY: 10-11% annually
            // This translates to roughly 0.027% per epoch (365 epochs per year)
            const ANNUAL_APY = 0.10; // 10% APY
            const EPOCHS_PER_YEAR = 365; // Approximately 1 epoch per day
            const REWARD_RATE_PER_EPOCH = ANNUAL_APY / EPOCHS_PER_YEAR;

            const stakeBig = new Big(validatorStake);
            const expectedReward = stakeBig.times(REWARD_RATE_PER_EPOCH);
            
            logger.debug('Missed reward calculation:', {
                validatorStake: this.nearApi.formatNearAmount(validatorStake),
                annualAPY: `${ANNUAL_APY * 100}%`,
                epochRate: `${REWARD_RATE_PER_EPOCH * 100}%`,
                expectedReward: this.nearApi.formatNearAmount(expectedReward.toString())
            });

            return expectedReward;
        } catch (error) {
            logger.error('Error calculating missed reward:', error);
            return new Big(0);
        }
    }

    async recordReward(rewardData) {
        try {
            // Check if this reward already exists
            const existingReward = this.rewards.find(r => 
                r.epochId === rewardData.epochId && 
                Math.abs(parseInt(r.blockHeight) - parseInt(rewardData.blockHeight)) < 100
            );

            if (existingReward) {
                logger.info(`Reward for epoch ${rewardData.epochId} already recorded`);
                return;
            }

            this.rewards.push(rewardData);
            this.lastCheckedEpoch = rewardData.epochId;
            
            await this.saveData();
            logger.info(`Recorded new reward: ${rewardData.rewardAmountNear} NEAR for epoch ${rewardData.epochId}`);
        } catch (error) {
            logger.error('Failed to record reward:', error);
            throw error;
        }
    }

    async recordMissedReward(missedRewardData) {
        try {
            // Check if this missed reward already exists
            const existingMissedReward = this.missedRewards.find(r => 
                r.epochId === missedRewardData.epochId
            );

            if (existingMissedReward) {
                logger.info(`Missed reward for epoch ${missedRewardData.epochId} already recorded`);
                return;
            }

            this.missedRewards.push(missedRewardData);
            
            await this.saveData();
            logger.warn(`Recorded missed reward: ${missedRewardData.missedAmountNear} NEAR for epoch ${missedRewardData.epochId}`);
        } catch (error) {
            logger.error('Failed to record missed reward:', error);
            throw error;
        }
    }

    getLastRecordedBalance() {
        // First try to get balance from last reward record
        if (this.rewards.length > 0) {
            const sortedRewards = this.rewards.sort((a, b) => 
                new Date(b.timestamp) - new Date(a.timestamp)
            );
            return sortedRewards[0].accountBalance;
        }

        // If no rewards, try to get from last missed reward record
        if (this.missedRewards.length > 0) {
            const sortedMissed = this.missedRewards.sort((a, b) => 
                new Date(b.timestamp) - new Date(a.timestamp)
            );
            
            const lastMissed = sortedMissed[0];
            if (lastMissed.stakedBalanceBefore) {
                return {
                    staked: lastMissed.stakedBalanceBefore,
                    total: lastMissed.stakedBalanceBefore, // Approximate
                    available: '0' // We don't track this in missed rewards
                };
            }
        }

        return null;
    }

    getTotalRewards() {
        return this.rewards.reduce((total, reward) => 
            total.plus(new Big(reward.rewardAmount)), new Big(0)
        );
    }

    getTotalMissedRewards() {
        return this.missedRewards.reduce((total, missed) => 
            total.plus(new Big(missed.missedAmount)), new Big(0)
        );
    }

    getRewardsSummary() {
        const totalRewards = this.getTotalRewards();
        const totalMissed = this.getTotalMissedRewards();
        const rewardCount = this.rewards.length;
        const missedCount = this.missedRewards.length;

        return {
            totalRewards: {
                yocto: totalRewards.toString(),
                near: this.nearApi.formatNearAmount(totalRewards.toString())
            },
            totalMissed: {
                yocto: totalMissed.toString(),
                near: this.nearApi.formatNearAmount(totalMissed.toString())
            },
            rewardCount,
            missedCount,
            efficiency: rewardCount / (rewardCount + missedCount) * 100,
            lastReward: this.rewards.length > 0 ? 
                this.rewards.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))[0] : null,
            lastMissed: this.missedRewards.length > 0 ? 
                this.missedRewards.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))[0] : null
        };
    }

    getRecentRewards(count = 10) {
        return this.rewards
            .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))
            .slice(0, count);
    }

    getRecentMissedRewards(count = 10) {
        return this.missedRewards
            .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))
            .slice(0, count);
    }

    async captureBalanceSnapshot(epochId, reason = 'epoch_transition') {
        try {
            const currentBalance = await this.nearApi.getAccountBalance(this.config.rewardsAccount);
            const epochInfo = await this.nearApi.getCurrentEpochInfo();
            
            const snapshot = {
                epochId: epochId,
                blockHeight: epochInfo.currentBlockHeight,
                timestamp: new Date().toISOString(),
                balance: currentBalance,
                reason: reason
            };

            // Store snapshot in a separate file for reference
            const snapshotPath = path.join(__dirname, '../../data/balance_snapshots.json');
            let snapshots = [];
            
            try {
                const existingData = await fs.readFile(snapshotPath, 'utf8');
                snapshots = JSON.parse(existingData);
            } catch (error) {
                if (error.code !== 'ENOENT') {
                    throw error;
                }
            }

            snapshots.push(snapshot);
            
            // Keep only last 100 snapshots
            if (snapshots.length > 100) {
                snapshots = snapshots.slice(-100);
            }

            await fs.writeFile(snapshotPath, JSON.stringify(snapshots, null, 2));
            
            logger.debug('Balance snapshot captured:', {
                epochId,
                stakedBalance: currentBalance.staked,
                totalBalance: currentBalance.total,
                reason
            });

            return snapshot;
        } catch (error) {
            logger.error('Failed to capture balance snapshot:', error);
            return null;
        }
    }

    async getBalanceHistory(epochCount = 10) {
        try {
            const snapshotPath = path.join(__dirname, '../../data/balance_snapshots.json');
            const data = await fs.readFile(snapshotPath, 'utf8');
            const snapshots = JSON.parse(data);
            
            return snapshots
                .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))
                .slice(0, epochCount);
        } catch (error) {
            logger.debug('No balance history found:', error.message);
            return [];
        }
    }
}

module.exports = RewardTracker;