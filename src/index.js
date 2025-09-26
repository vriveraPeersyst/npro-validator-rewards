require('dotenv').config();
const NearApiService = require('./services/nearApi');
const RewardTracker = require('./services/rewardTracker');
const EpochMonitor = require('./services/epochMonitor');
const logger = require('./utils/logger');
const express = require('express');

class ValidatorRewardsTracker {
    constructor() {
        this.config = {
            network: process.env.NEAR_NETWORK || 'mainnet',
            rpcUrl: process.env.NEAR_RPC_URL || 'https://rpc.mainnet.near.org',
            validatorAccount: process.env.VALIDATOR_ACCOUNT || 'npro.poolv1.near',
            rewardsAccount: process.env.REWARDS_ACCOUNT || 'npro-validator.near',
            checkIntervalMinutes: parseInt(process.env.CHECK_INTERVAL_MINUTES) || 60,
            port: parseInt(process.env.PORT) || 3000,
            enableApi: process.env.ENABLE_API === 'true'
        };

        this.nearApi = null;
        this.rewardTracker = null;
        this.epochMonitor = null;
        this.app = null;
        this.server = null;
    }

    async initialize() {
        try {
            logger.info('Initializing NEAR Validator Rewards Tracker...');
            logger.info(`Configuration:`, {
                network: this.config.network,
                validatorAccount: this.config.validatorAccount,
                rewardsAccount: this.config.rewardsAccount,
                checkInterval: `${this.config.checkIntervalMinutes} minutes`
            });

            // Initialize NEAR API
            this.nearApi = new NearApiService(this.config);
            await this.nearApi.initialize();

            // Initialize RewardTracker
            this.rewardTracker = new RewardTracker(this.nearApi, this.config);
            await this.rewardTracker.initialize();

            // Initialize EpochMonitor
            this.epochMonitor = new EpochMonitor(this.nearApi, this.rewardTracker, this.config);
            await this.epochMonitor.initialize();

            // Setup API if enabled
            if (this.config.enableApi) {
                this.setupApi();
            }

            logger.info('✅ NEAR Validator Rewards Tracker initialized successfully');

        } catch (error) {
            logger.error('❌ Failed to initialize ValidatorRewardsTracker:', error);
            throw error;
        }
    }

    setupApi() {
        this.app = express();
        this.app.use(express.json());

        // CORS middleware
        this.app.use((req, res, next) => {
            res.header('Access-Control-Allow-Origin', '*');
            res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept');
            next();
        });

        // API Routes
        this.app.get('/api/status', (req, res) => {
            res.json({
                status: 'online',
                validator: this.config.validatorAccount,
                rewardsAccount: this.config.rewardsAccount,
                network: this.config.network,
                monitoring: this.epochMonitor.isActive(),
                currentEpoch: this.epochMonitor.getCurrentEpochId(),
                timestamp: new Date().toISOString()
            });
        });

        this.app.get('/api/rewards', (req, res) => {
            try {
                const summary = this.rewardTracker.getRewardsSummary();
                res.json(summary);
            } catch (error) {
                logger.error('Error getting rewards summary:', error);
                res.status(500).json({ error: 'Failed to get rewards summary' });
            }
        });

        this.app.get('/api/rewards/recent', (req, res) => {
            try {
                const count = parseInt(req.query.count) || 10;
                const recent = this.rewardTracker.getRecentRewards(count);
                res.json(recent);
            } catch (error) {
                logger.error('Error getting recent rewards:', error);
                res.status(500).json({ error: 'Failed to get recent rewards' });
            }
        });

        this.app.get('/api/rewards/missed', (req, res) => {
            try {
                const count = parseInt(req.query.count) || 10;
                const missed = this.rewardTracker.getRecentMissedRewards(count);
                res.json(missed);
            } catch (error) {
                logger.error('Error getting missed rewards:', error);
                res.status(500).json({ error: 'Failed to get missed rewards' });
            }
        });

        this.app.get('/api/validator/info', async (req, res) => {
            try {
                const epochInfo = await this.nearApi.getCurrentEpochInfo();
                const validatorInfo = await this.nearApi.getValidatorInfo(
                    epochInfo.currentEpochId,
                    this.config.validatorAccount
                );
                
                res.json({
                    epochInfo,
                    validatorInfo,
                    timestamp: new Date().toISOString()
                });
            } catch (error) {
                logger.error('Error getting validator info:', error);
                res.status(500).json({ error: 'Failed to get validator info' });
            }
        });

        this.app.get('/api/account/balance', async (req, res) => {
            try {
                const balance = await this.nearApi.getAccountBalance(this.config.rewardsAccount);
                res.json(balance);
            } catch (error) {
                logger.error('Error getting account balance:', error);
                res.status(500).json({ error: 'Failed to get account balance' });
            }
        });

        this.app.get('/api/account/balance/history', async (req, res) => {
            try {
                const count = parseInt(req.query.count) || 10;
                const history = await this.rewardTracker.getBalanceHistory(count);
                res.json(history);
            } catch (error) {
                logger.error('Error getting balance history:', error);
                res.status(500).json({ error: 'Failed to get balance history' });
            }
        });

        this.app.get('/api/account/balance/summary', async (req, res) => {
            try {
                const count = parseInt(req.query.count) || 10;
                const history = await this.rewardTracker.getBalanceHistory(count);
                const currentEpoch = await this.nearApi.getCurrentEpochInfo();
                
                // Format the balance history for better readability
                const formattedHistory = await Promise.all(history.map(async (snapshot) => {
                    const epochNumber = snapshot.epochId === currentEpoch.currentEpochId ? 
                        currentEpoch.epochHeight : 
                        await this.nearApi.getEpochHeight(snapshot.epochId);
                    
                    return {
                        epochNumber: epochNumber || 'unknown',
                        epochId: snapshot.epochId,
                        timestamp: new Date(snapshot.timestamp).toLocaleString(),
                        balances: {
                            total: parseFloat(snapshot.balance.total).toFixed(4) + ' NEAR',
                            available: parseFloat(snapshot.balance.available).toFixed(4) + ' NEAR',
                            staked: parseFloat(snapshot.balance.staked).toFixed(4) + ' NEAR',
                            stateStaked: parseFloat(snapshot.balance.stateStaked).toFixed(4) + ' NEAR'
                        },
                        blockHeight: snapshot.blockHeight,
                        reason: snapshot.reason
                    };
                }));
                
                res.json({
                    count: formattedHistory.length,
                    snapshots: formattedHistory
                });
            } catch (error) {
                logger.error('Error getting balance summary:', error);
                res.status(500).json({ error: 'Failed to get balance summary' });
            }
        });

        this.app.post('/api/balance/snapshot', async (req, res) => {
            try {
                const reason = req.body.reason || 'manual_snapshot';
                const epochInfo = await this.nearApi.getCurrentEpochInfo();
                const snapshot = await this.rewardTracker.captureBalanceSnapshot(
                    epochInfo.currentEpochId, 
                    reason
                );
                res.json({ success: true, snapshot });
            } catch (error) {
                logger.error('Error capturing balance snapshot:', error);
                res.status(500).json({ error: 'Failed to capture balance snapshot' });
            }
        });

        this.app.post('/api/check/force', async (req, res) => {
            try {
                await this.epochMonitor.forceCheck();
                res.json({ success: true, message: 'Force check completed' });
            } catch (error) {
                logger.error('Error during force check:', error);
                res.status(500).json({ error: 'Force check failed' });
            }
        });

        // Health check endpoint
        this.app.get('/health', (req, res) => {
            res.json({ 
                status: 'healthy',
                timestamp: new Date().toISOString(),
                uptime: process.uptime()
            });
        });

        // 404 handler
        this.app.use((req, res) => {
            res.status(404).json({ error: 'Endpoint not found' });
        });

        // Error handler
        this.app.use((err, req, res, next) => {
            logger.error('API Error:', err);
            res.status(500).json({ error: 'Internal server error' });
        });
    }

    async start() {
        try {
            // Start monitoring
            this.epochMonitor.startMonitoring();
            logger.info('🔄 Epoch monitoring started');

            // Start API server if enabled
            if (this.config.enableApi && this.app) {
                this.server = this.app.listen(this.config.port, () => {
                    logger.info(`🚀 API server started on port ${this.config.port}`);
                    logger.info(`📊 API endpoints available at http://localhost:${this.config.port}/api/`);
                });
            }

            // Log initial status
            await this.logInitialStatus();

            logger.info('✅ NEAR Validator Rewards Tracker is now running!');
            logger.info(`📈 Tracking rewards for validator: ${this.config.validatorAccount}`);
            logger.info(`💰 Rewards recipient account: ${this.config.rewardsAccount}`);
            logger.info(`⏱️  Check interval: ${this.config.checkIntervalMinutes} minutes`);

        } catch (error) {
            logger.error('❌ Failed to start ValidatorRewardsTracker:', error);
            throw error;
        }
    }

    async logInitialStatus() {
        try {
            const summary = this.rewardTracker.getRewardsSummary();
            const epochInfo = await this.nearApi.getCurrentEpochInfo();
            const balance = await this.nearApi.getAccountBalance(this.config.rewardsAccount);

            logger.info('📊 Current Status:', {
                currentEpoch: epochInfo.currentEpochId,
                accountBalance: balance.near + ' NEAR',
                totalRewardsTracked: summary.totalRewards.near + ' NEAR',
                totalMissedRewards: summary.totalMissed.near + ' NEAR',
                rewardCount: summary.rewardCount,
                missedCount: summary.missedCount,
                efficiency: summary.efficiency ? summary.efficiency.toFixed(2) + '%' : '0%'
            });

        } catch (error) {
            logger.warn('Could not log initial status:', error.message);
        }
    }

    async stop() {
        try {
            logger.info('Stopping NEAR Validator Rewards Tracker...');

            // Stop monitoring
            if (this.epochMonitor) {
                this.epochMonitor.stopMonitoring();
            }

            // Close API server
            if (this.server) {
                await new Promise((resolve) => {
                    this.server.close(resolve);
                });
                logger.info('API server stopped');
            }

            logger.info('✅ NEAR Validator Rewards Tracker stopped successfully');

        } catch (error) {
            logger.error('❌ Error stopping ValidatorRewardsTracker:', error);
        }
    }
}

// Handle graceful shutdown
const tracker = new ValidatorRewardsTracker();

process.on('SIGTERM', async () => {
    logger.info('Received SIGTERM, shutting down gracefully...');
    await tracker.stop();
    process.exit(0);
});

process.on('SIGINT', async () => {
    logger.info('Received SIGINT, shutting down gracefully...');
    await tracker.stop();
    process.exit(0);
});

process.on('unhandledRejection', (reason, promise) => {
    logger.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

process.on('uncaughtException', (error) => {
    logger.error('Uncaught Exception:', error);
    process.exit(1);
});

// Start the application
async function main() {
    try {
        await tracker.initialize();
        await tracker.start();
    } catch (error) {
        logger.error('Failed to start application:', error);
        process.exit(1);
    }
}

// Only run if this file is executed directly
if (require.main === module) {
    main().catch(error => {
        logger.error('Fatal error:', error);
        process.exit(1);
    });
}

module.exports = ValidatorRewardsTracker;