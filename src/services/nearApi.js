const { connect, keyStores, utils } = require('near-api-js');
const Big = require('big.js');
const logger = require('../utils/logger');

class NearApiService {
    constructor(config) {
        this.config = config;
        this.connection = null;
        this.archiveConnection = null; // Add archive connection
        this.account = null;
        
        // Archive RPC endpoint for historical data
        this.archiveRpcUrl = process.env.NEAR_ARCHIVE_RPC_URL || 'https://proportionate-quiet-forest.near-mainnet.quiknode.pro/619efcf5cb1181e6e7b7d86039d820522f8b12a7/';
    }

    async initialize() {
        try {
            const keyStore = new keyStores.InMemoryKeyStore();
            
            const connectionConfig = {
                networkId: this.config.network,
                keyStore: keyStore,
                nodeUrl: this.config.rpcUrl,
                walletUrl: `https://wallet.${this.config.network}.near.org`,
                helperUrl: `https://helper.${this.config.network}.near.org`,
                explorerUrl: `https://explorer.${this.config.network}.near.org`,
            };

            this.connection = await connect(connectionConfig);
            
            // Also initialize archive connection for historical data
            const archiveConfig = {
                ...connectionConfig,
                nodeUrl: this.archiveRpcUrl
            };
            this.archiveConnection = await connect(archiveConfig);
            
            logger.info(`Connected to NEAR ${this.config.network} network`);
            logger.info(`Archive RPC: ${this.archiveRpcUrl}`);
            
            return true;
        } catch (error) {
            logger.error('Failed to initialize NEAR API connection:', error);
            throw error;
        }
    }

    async getCurrentEpochInfo() {
        try {
            const provider = this.connection.connection.provider;
            const status = await provider.status();
            
            return {
                currentEpochId: status.sync_info.epoch_id,
                currentBlockHeight: status.sync_info.latest_block_height,
                epochStartHeight: status.sync_info.epoch_start_height,
                epochHeight: status.sync_info.epoch_height // This gives us the epoch number
            };
        } catch (error) {
            logger.error('Failed to get current epoch info:', error);
            throw error;
        }
    }

    async getEpochHeight(epochId = null) {
        try {
            const provider = this.connection.connection.provider;
            
            if (!epochId) {
                const status = await provider.status();
                return status.sync_info.epoch_height;
            }
            
            // For a specific epoch ID, we need to get the block info
            // This is a simplified approach - in reality, you'd need to query historical data
            const status = await provider.status();
            if (status.sync_info.epoch_id === epochId) {
                return status.sync_info.epoch_height;
            }
            
            // Return null if we can't determine the epoch number for historical epochs
            return null;
        } catch (error) {
            logger.error('Failed to get epoch height:', error);
            return null;
        }
    }

    async getValidatorInfo(epochId, accountId) {
        try {
            const provider = this.connection.connection.provider;
            
            const validators = await provider.validators(epochId);
            
            const currentValidator = validators.current_validators.find(
                v => v.account_id === accountId
            );
            
            const nextValidator = validators.next_validators.find(
                v => v.account_id === accountId
            );

            return {
                current: currentValidator,
                next: nextValidator,
                epochId: epochId
            };
        } catch (error) {
            logger.error(`Failed to get validator info for ${accountId}:`, error);
            return null;
        }
    }

    async getAccountTransactions(accountId, limit = 100) {
        try {
            const account = await this.connection.account(accountId);
            const accessKey = await account.getAccessKeys();
            
            // Get recent transactions for the account
            const result = await this.connection.connection.provider.query({
                request_type: 'view_account',
                finality: 'final',
                account_id: accountId
            });

            return result;
        } catch (error) {
            logger.error(`Failed to get transactions for ${accountId}:`, error);
            throw error;
        }
    }

    async getBlockByHeight(blockHeight) {
        try {
            const provider = this.connection.connection.provider;
            const block = await provider.block({ blockHeight });
            return block;
        } catch (error) {
            logger.error(`Failed to get block at height ${blockHeight}:`, error);
            throw error;
        }
    }

    async getEpochValidatorRewards(epochId) {
        try {
            const provider = this.connection.connection.provider;
            
            // Get validator information for the epoch
            const validators = await provider.validators(epochId);
            
            // Calculate expected rewards based on validator stake and performance
            const totalStake = validators.current_validators.reduce(
                (sum, validator) => sum.plus(new Big(validator.stake)),
                new Big(0)
            );

            const epochRewards = [];
            
            for (const validator of validators.current_validators) {
                const stake = new Big(validator.stake);
                const stakePercentage = stake.div(totalStake);
                
                // This is a simplified calculation - actual rewards depend on
                // block production, chunk production, and other factors
                epochRewards.push({
                    accountId: validator.account_id,
                    stake: validator.stake,
                    stakePercentage: stakePercentage.toFixed(6),
                    numProducedBlocks: validator.num_produced_blocks || 0,
                    numExpectedBlocks: validator.num_expected_blocks || 0,
                    numProducedChunks: validator.num_produced_chunks || 0,
                    numExpectedChunks: validator.num_expected_chunks || 0
                });
            }

            return epochRewards;
        } catch (error) {
            logger.error(`Failed to get epoch rewards for ${epochId}:`, error);
            throw error;
        }
    }

    async getAccountBalance(accountId) {
        try {
            const account = await this.connection.account(accountId);
            const balance = await account.getAccountBalance();
            
            return {
                total: utils.format.formatNearAmount(balance.total),
                available: utils.format.formatNearAmount(balance.available),
                staked: utils.format.formatNearAmount(balance.staked),
                stateStaked: utils.format.formatNearAmount(balance.stateStaked),
                totalInYocto: balance.total,
                availableInYocto: balance.available
            };
        } catch (error) {
            logger.error(`Failed to get account balance for ${accountId}:`, error);
            throw error;
        }
    }

    formatNearAmount(amountInYocto) {
        return utils.format.formatNearAmount(amountInYocto);
    }

    parseNearAmount(nearAmount) {
        return utils.format.parseNearAmount(nearAmount);
    }

    async getRecentBlocks(limit = 10) {
        try {
            const provider = this.connection.connection.provider;
            const status = await provider.status();
            const latestBlockHeight = status.sync_info.latest_block_height;
            
            const blocks = [];
            for (let i = 0; i < limit; i++) {
                const blockHeight = latestBlockHeight - i;
                try {
                    const block = await this.getBlockByHeight(blockHeight);
                    blocks.push(block);
                } catch (error) {
                    logger.warn(`Failed to get block at height ${blockHeight}:`, error.message);
                }
            }
            
            return blocks;
        } catch (error) {
            logger.error('Failed to get recent blocks:', error);
            throw error;
        }
    }

    // Method to get historical account state using archive RPC
    async getHistoricalAccountState(accountId, blockId) {
        try {
            if (!this.archiveConnection) {
                throw new Error('Archive connection not initialized');
            }

            const provider = this.archiveConnection.connection.provider;
            
            const accountState = await provider.query({
                request_type: 'view_account',
                finality: 'final',
                account_id: accountId,
                block_id: blockId
            });

            return {
                amount: accountState.amount,
                locked: accountState.locked,
                block_height: accountState.block_height,
                block_hash: accountState.block_hash
            };
        } catch (error) {
            logger.error(`Failed to get historical account state for ${accountId}:`, error);
            return null;
        }
    }

    // Method to get block info using archive RPC
    async getHistoricalBlock(blockId) {
        try {
            if (!this.archiveConnection) {
                throw new Error('Archive connection not initialized');
            }

            const provider = this.archiveConnection.connection.provider;
            
            const block = await provider.block({ blockId });
            return block;
        } catch (error) {
            logger.error(`Failed to get historical block ${blockId}:`, error);
            return null;
        }
    }
}

module.exports = NearApiService;