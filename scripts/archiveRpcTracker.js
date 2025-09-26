#!/usr/bin/env node

const { connect, keyStores } = require('near-api-js');
const fs = require('fs').promises;
const path = require('path');
const Big = require('big.js');
require('dotenv').config();

class ArchiveRpcTracker {
    constructor() {
        this.nearApi = null;
        this.validatorAccount = 'npro.poolv1.near';
        this.rewardsAccount = 'npro-validator.near';
        
        // Starting point
        this.startBlock = 164137435;
        this.startEpoch = 1;
        this.endBlock = 165555000;
        this.blocksPerEpoch = 43200;
        
        // Calculate end epoch
        this.endEpoch = Math.floor(this.startEpoch + (this.endBlock - this.startBlock) / this.blocksPerEpoch);
        
        // Use QuickNode archive RPC as primary
        this.archiveRpcUrl = process.env.NEAR_ARCHIVE_RPC_URL;
        
        // More permissive rate limiting for paid endpoint
        this.rateLimit = 1000; // 1 second between requests
        this.lastCall = 0;
        
        console.log(`🎯 Tracking epochs ${this.startEpoch} to ${this.endEpoch}`);
        console.log(`📊 Block range: ${this.startBlock.toLocaleString()} to ${this.endBlock.toLocaleString()}`);
        console.log(`🔗 Using archive RPC: ${this.archiveRpcUrl}`);
    }

    async initialize() {
        const keyStore = new keyStores.InMemoryKeyStore();
        const config = {
            networkId: 'mainnet',
            keyStore: keyStore,
            nodeUrl: this.archiveRpcUrl // Use archive RPC directly
        };

        this.nearApi = await connect(config);
        console.log(`✅ Connected to NEAR archive RPC`);
    }

    async sleep(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    async rateLimitDelay() {
        const now = Date.now();
        const timeSinceLastCall = now - this.lastCall;
        
        if (timeSinceLastCall < this.rateLimit) {
            const waitTime = this.rateLimit - timeSinceLastCall;
            await this.sleep(waitTime);
        }
        
        this.lastCall = Date.now();
    }

    async getAccountStateAtBlock(accountId, blockHeight) {
        try {
            await this.rateLimitDelay();
            
            if (accountId === this.rewardsAccount) {
                // For rewards account, get staked balance from the pool contract
                return await this.getRewardsAccountPoolBalance(blockHeight);
            } else {
                // For validator pool, get the account state normally
                const provider = this.nearApi.connection.provider;
                
                const accountState = await provider.query({
                    request_type: 'view_account',
                    finality: 'final',
                    account_id: accountId,
                    block_id: blockHeight
                });

                const amount = new Big(accountState.amount || '0');
                const locked = new Big(accountState.locked || '0');
                const total = amount.plus(locked);

                return {
                    blockHeight,
                    accountId,
                    amount: accountState.amount,
                    locked: accountState.locked,
                    amountNear: amount.div('1000000000000000000000000').toFixed(6),
                    lockedNear: locked.div('1000000000000000000000000').toFixed(6),
                    totalNear: total.div('1000000000000000000000000').toFixed(6),
                    // For pool, track liquid balance as "staked"
                    stakedNear: amount.div('1000000000000000000000000').toFixed(6)
                };
            }
        } catch (error) {
            console.warn(`⚠️  Failed to get ${accountId} state at block ${blockHeight}: ${error.message}`);
            return null;
        }
    }

    async getRewardsAccountPoolBalance(blockHeight) {
        try {
            await this.rateLimitDelay();
            
            const provider = this.nearApi.connection.provider;
            
            // Create the args for the function call
            const args = { account_id: this.rewardsAccount };
            const argsBase64 = Buffer.from(JSON.stringify(args)).toString('base64');
            
            const result = await provider.query({
                request_type: 'call_function',
                finality: 'final',
                account_id: this.validatorAccount,
                method_name: 'get_account',
                args_base64: argsBase64,
                block_id: blockHeight
            });
            
            // Decode the result
            const resultString = String.fromCharCode(...result.result);
            const poolData = JSON.parse(resultString);
            
            const stakedAmount = new Big(poolData.staked_balance || '0');
            const unstakedAmount = new Big(poolData.unstaked_balance || '0');
            const total = stakedAmount.plus(unstakedAmount);
            
            return {
                blockHeight,
                accountId: this.rewardsAccount,
                amount: poolData.unstaked_balance || '0',
                locked: poolData.staked_balance || '0', // Use staked_balance as "locked"
                amountNear: unstakedAmount.div('1000000000000000000000000').toFixed(6),
                lockedNear: stakedAmount.div('1000000000000000000000000').toFixed(6),
                totalNear: total.div('1000000000000000000000000').toFixed(6),
                // For rewards account, track staked balance from pool
                stakedNear: stakedAmount.div('1000000000000000000000000').toFixed(6)
            };
        } catch (error) {
            console.warn(`⚠️  Pool query failed for ${this.rewardsAccount} at block ${blockHeight}: ${error.message}`);
            
            // Fallback to regular account state
            const provider = this.nearApi.connection.provider;
            
            const accountState = await provider.query({
                request_type: 'view_account',
                finality: 'final',
                account_id: this.rewardsAccount,
                block_id: blockHeight
            });

            const amount = new Big(accountState.amount || '0');
            const locked = new Big(accountState.locked || '0');
            const total = amount.plus(locked);

            return {
                blockHeight,
                accountId: this.rewardsAccount,
                amount: accountState.amount,
                locked: accountState.locked,
                amountNear: amount.div('1000000000000000000000000').toFixed(6),
                lockedNear: locked.div('1000000000000000000000000').toFixed(6),
                totalNear: total.div('1000000000000000000000000').toFixed(6),
                // Fallback to locked balance
                stakedNear: locked.div('1000000000000000000000000').toFixed(6)
            };
        }
    }

    async getEpochEndBlock(epochNum) {
        return this.startBlock + (epochNum - this.startEpoch + 1) * this.blocksPerEpoch - 1;
    }

    async trackEpochBalances() {
        const results = [];
        const rewards = [];
        const missedRewards = [];

        console.log(`\n🚀 Starting epoch-by-epoch balance tracking...`);
        console.log(`📊 Processing ${this.endEpoch - this.startEpoch + 1} epochs`);

        let prevRewardsBalance = null;
        let prevValidatorBalance = null;

        for (let epochNum = this.startEpoch; epochNum <= this.endEpoch; epochNum++) {
            const epochEndBlock = await this.getEpochEndBlock(epochNum);
            
            console.log(`\n📅 EPOCH ${epochNum} (block ${epochEndBlock.toLocaleString()})`);
            console.log('-'.repeat(50));

            // Get rewards account balance
            const rewardsState = await this.getAccountStateAtBlock(this.rewardsAccount, epochEndBlock);
            
            // Get validator pool balance  
            const validatorState = await this.getAccountStateAtBlock(this.validatorAccount, epochEndBlock);

            if (rewardsState && validatorState) {
                const epochData = {
                    epochNum,
                    epochEndBlock,
                    rewardsAccount: {
                        ...rewardsState,
                        balanceChange: prevRewardsBalance ? 
                            parseFloat(rewardsState.stakedNear) - parseFloat(prevRewardsBalance) : 0
                    },
                    validatorAccount: {
                        ...validatorState,
                        balanceChange: prevValidatorBalance ? 
                            parseFloat(validatorState.stakedNear) - parseFloat(prevValidatorBalance) : 0
                    }
                };

                results.push(epochData);

                // Display results
                console.log(`💰 ${this.rewardsAccount}:`);
                console.log(`   Liquid: ${rewardsState.amountNear} NEAR`);
                console.log(`   Staked: ${rewardsState.stakedNear} NEAR`);
                console.log(`   Total: ${rewardsState.totalNear} NEAR`);
                console.log(`   Staked Change: ${epochData.rewardsAccount.balanceChange >= 0 ? '+' : ''}${epochData.rewardsAccount.balanceChange.toFixed(6)} NEAR`);
                
                console.log(`🏛️  ${this.validatorAccount}:`);
                console.log(`   Liquid: ${validatorState.amountNear} NEAR`);
                console.log(`   Total Staked: ${validatorState.stakedNear} NEAR`);
                console.log(`   Total: ${validatorState.totalNear} NEAR`);
                console.log(`   Staked Change: ${epochData.validatorAccount.balanceChange >= 0 ? '+' : ''}${epochData.validatorAccount.balanceChange.toFixed(6)} NEAR`);

                // Detect rewards
                if (epochData.rewardsAccount.balanceChange > 0.1) {
                    console.log(`   🎉 REWARD DETECTED: +${epochData.rewardsAccount.balanceChange.toFixed(6)} NEAR`);
                    rewards.push({
                        epoch: epochNum,
                        amount: epochData.rewardsAccount.balanceChange,
                        blockHeight: epochEndBlock
                    });
                } else if (Math.abs(epochData.rewardsAccount.balanceChange) < 0.01) {
                    console.log(`   ⚠️  POTENTIAL MISSED REWARD`);
                    missedRewards.push({
                        epoch: epochNum,
                        blockHeight: epochEndBlock
                    });
                }

                prevRewardsBalance = parseFloat(rewardsState.stakedNear);
                prevValidatorBalance = parseFloat(validatorState.stakedNear);
            } else {
                console.log(`❌ Failed to get data for epoch ${epochNum}`);
            }

            // Progress indicator
            const progress = ((epochNum - this.startEpoch + 1) / (this.endEpoch - this.startEpoch + 1) * 100);
            console.log(`📊 Progress: ${progress.toFixed(1)}%`);
        }

        return { results, rewards, missedRewards };
    }

    async saveResults(data) {
        const dataDir = path.join(process.cwd(), 'data');
        
        try {
            await fs.mkdir(dataDir, { recursive: true });
            
            // Save detailed results
            await fs.writeFile(
                path.join(dataDir, 'archive_epoch_tracking.json'),
                JSON.stringify(data.results, null, 2)
            );
            
            // Save rewards
            await fs.writeFile(
                path.join(dataDir, 'archive_rewards.json'),
                JSON.stringify(data.rewards, null, 2)
            );
            
            // Save missed rewards
            await fs.writeFile(
                path.join(dataDir, 'archive_missed_rewards.json'),
                JSON.stringify(data.missedRewards, null, 2)
            );
            
            // Save human-readable text report
            await this.saveTextReport(data, dataDir);
            
            console.log('\n💾 Results saved to data/ directory');
            
        } catch (error) {
            console.error('❌ Failed to save results:', error);
        }
    }

    async saveTextReport(data, dataDir) {
        const { results, rewards, missedRewards } = data;
        
        let report = '';
        
        // Header
        report += '===============================================\n';
        report += '🎯 NPRO VALIDATOR REWARDS TRACKING REPORT\n';
        report += '===============================================\n\n';
        
        report += `📊 Summary:\n`;
        report += `   • Epochs processed: ${results.length}\n`;
        report += `   • Rewards detected: ${rewards.length}\n`;
        report += `   • Potential missed rewards: ${missedRewards.length}\n`;
        
        if (rewards.length > 0) {
            const totalRewards = rewards.reduce((sum, r) => sum + r.amount, 0);
            report += `   • Total rewards: ${totalRewards.toFixed(6)} NEAR\n`;
            report += `   • Average reward: ${(totalRewards / rewards.length).toFixed(6)} NEAR\n`;
        }
        
        report += `\n📅 Tracking Period:\n`;
        report += `   • Start epoch: ${this.startEpoch}\n`;
        report += `   • End epoch: ${this.endEpoch}\n`;
        report += `   • Start block: ${this.startBlock.toLocaleString()}\n`;
        report += `   • End block: ${this.endBlock.toLocaleString()}\n\n`;
        
        // Rewards section
        if (rewards.length > 0) {
            report += '💰 DETECTED REWARDS:\n';
            report += '===================\n';
            
            rewards.forEach(reward => {
                report += `Epoch ${reward.epoch}: +${reward.amount.toFixed(6)} NEAR (Block ${reward.blockHeight.toLocaleString()})\n`;
            });
            report += '\n';
        }
        
        // Missed rewards section
        if (missedRewards.length > 0) {
            report += '⚠️  POTENTIAL MISSED REWARDS:\n';
            report += '=============================\n';
            
            missedRewards.forEach(missed => {
                report += `Epoch ${missed.epoch}: No reward detected (Block ${missed.blockHeight.toLocaleString()})\n`;
            });
            report += '\n';
        }
        
        // Detailed epoch-by-epoch breakdown
        report += '📊 EPOCH-BY-EPOCH BREAKDOWN:\n';
        report += '============================\n\n';
        
        results.forEach(epoch => {
            report += `EPOCH ${epoch.epochNum} (Block ${epoch.epochEndBlock.toLocaleString()})\n`;
            report += '-'.repeat(50) + '\n';
            
            // Rewards account
            report += `💰 ${this.rewardsAccount}:\n`;
            report += `   Liquid: ${epoch.rewardsAccount.amountNear} NEAR\n`;
            report += `   Staked: ${epoch.rewardsAccount.stakedNear} NEAR\n`;
            report += `   Total: ${epoch.rewardsAccount.totalNear} NEAR\n`;
            report += `   Change: ${epoch.rewardsAccount.balanceChange >= 0 ? '+' : ''}${epoch.rewardsAccount.balanceChange.toFixed(6)} NEAR\n`;
            
            // Validator account
            report += `🏛️  ${this.validatorAccount}:\n`;
            report += `   Liquid: ${epoch.validatorAccount.amountNear} NEAR\n`;
            report += `   Total Staked: ${epoch.validatorAccount.stakedNear} NEAR\n`;
            report += `   Total: ${epoch.validatorAccount.totalNear} NEAR\n`;
            report += `   Change: ${epoch.validatorAccount.balanceChange >= 0 ? '+' : ''}${epoch.validatorAccount.balanceChange.toFixed(6)} NEAR\n`;
            
            // Status
            if (epoch.rewardsAccount.balanceChange > 0.1) {
                report += `   🎉 REWARD DETECTED: +${epoch.rewardsAccount.balanceChange.toFixed(6)} NEAR\n`;
            } else if (Math.abs(epoch.rewardsAccount.balanceChange) < 0.01) {
                report += `   ⚠️  POTENTIAL MISSED REWARD\n`;
            }
            
            report += '\n';
        });
        
        // Footer
        report += '===============================================\n';
        report += `Generated on: ${new Date().toISOString()}\n`;
        report += `Archive RPC: ${this.archiveRpcUrl}\n`;
        report += '===============================================\n';
        
        // Save the text report
        await fs.writeFile(
            path.join(dataDir, 'validator_rewards_report.txt'),
            report
        );
    }

    async run() {
        try {
            await this.initialize();
            
            const data = await this.trackEpochBalances();
            await this.saveResults(data);
            
            console.log('\n' + '='.repeat(60));
            console.log('📊 FINAL SUMMARY');
            console.log('='.repeat(60));
            console.log(`🔢 Epochs processed: ${data.results.length}`);
            console.log(`💰 Rewards detected: ${data.rewards.length}`);
            console.log(`⚠️  Potential missed rewards: ${data.missedRewards.length}`);
            
            if (data.rewards.length > 0) {
                const totalRewards = data.rewards.reduce((sum, r) => sum + r.amount, 0);
                console.log(`💎 Total rewards: ${totalRewards.toFixed(6)} NEAR`);
                console.log(`📊 Average reward: ${(totalRewards / data.rewards.length).toFixed(6)} NEAR`);
            }
            
            console.log(`📁 Data saved to:`);
            console.log(`   • data/archive_epoch_tracking.json`);
            console.log(`   • data/validator_rewards_report.txt`);
            console.log(`   • data/archive_rewards.json`);
            console.log(`   • data/archive_missed_rewards.json`);
            
        } catch (error) {
            console.error('❌ Archive RPC tracking failed:', error);
        }
    }
}

// Run the tracker
if (require.main === module) {
    const tracker = new ArchiveRpcTracker();
    tracker.run();
}

module.exports = ArchiveRpcTracker;