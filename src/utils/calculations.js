const Big = require('big.js');
const { utils } = require('near-api-js');

/**
 * Calculate expected reward amount based on validator stake and epoch parameters
 * @param {string} stake - Validator stake in yoctoNEAR
 * @param {number} performance - Performance ratio (0-1)
 * @param {string} epochId - Epoch identifier
 * @returns {Big} - Expected reward amount in yoctoNEAR
 */
function calculateRewardAmount(stake, performance = 1.0, epochId = null) {
    try {
        // NEAR protocol approximate reward rate per epoch
        // This is a simplified calculation - actual rewards depend on many factors
        const APPROXIMATE_EPOCH_REWARD_RATE = 0.000045; // ~4.5% annually / ~8760 epochs per year
        
        const stakeBig = new Big(stake);
        const baseReward = stakeBig.times(APPROXIMATE_EPOCH_REWARD_RATE);
        const actualReward = baseReward.times(performance);
        
        return actualReward;
    } catch (error) {
        console.error('Error calculating reward amount:', error);
        return new Big(0);
    }
}

/**
 * Calculate missed reward amount based on poor performance
 * @param {string} stake - Validator stake in yoctoNEAR
 * @param {number} missedPerformance - Percentage of performance missed (0-1)
 * @param {string} epochId - Epoch identifier
 * @returns {Big} - Missed reward amount in yoctoNEAR
 */
function calculateMissedReward(stake, missedPerformance, epochId = null) {
    try {
        const expectedReward = calculateRewardAmount(stake, 1.0, epochId);
        const missedReward = expectedReward.times(missedPerformance);
        
        return missedReward;
    } catch (error) {
        console.error('Error calculating missed reward:', error);
        return new Big(0);
    }
}

/**
 * Calculate validator performance metrics
 * @param {number} expectedBlocks - Expected blocks to produce
 * @param {number} producedBlocks - Actually produced blocks
 * @param {number} expectedChunks - Expected chunks to produce
 * @param {number} producedChunks - Actually produced chunks
 * @returns {Object} - Performance metrics
 */
function calculatePerformanceMetrics(expectedBlocks, producedBlocks, expectedChunks, producedChunks) {
    const blockPerformance = expectedBlocks > 0 ? producedBlocks / expectedBlocks : 0;
    const chunkPerformance = expectedChunks > 0 ? producedChunks / expectedChunks : 0;
    
    // Weight blocks and chunks equally for overall performance
    const overallPerformance = (blockPerformance + chunkPerformance) / 2;
    
    return {
        blockPerformance: {
            expected: expectedBlocks,
            produced: producedBlocks,
            ratio: blockPerformance,
            percentage: (blockPerformance * 100).toFixed(2)
        },
        chunkPerformance: {
            expected: expectedChunks,
            produced: producedChunks,
            ratio: chunkPerformance,
            percentage: (chunkPerformance * 100).toFixed(2)
        },
        overall: {
            ratio: overallPerformance,
            percentage: (overallPerformance * 100).toFixed(2),
            isGood: overallPerformance >= 0.95,
            isFair: overallPerformance >= 0.80,
            isPoor: overallPerformance < 0.80
        }
    };
}

/**
 * Calculate annual reward rate based on epoch rewards
 * @param {Array} rewards - Array of reward records
 * @returns {Object} - Annual reward calculations
 */
function calculateAnnualRewardRate(rewards) {
    if (!rewards || rewards.length === 0) {
        return {
            totalRewards: '0',
            averagePerEpoch: '0',
            estimatedAnnual: '0',
            annualRate: 0
        };
    }

    const totalRewards = rewards.reduce((sum, reward) => 
        sum.plus(new Big(reward.rewardAmount)), new Big(0)
    );

    const averagePerEpoch = totalRewards.div(rewards.length);
    
    // Approximate epochs per year (NEAR has ~1 epoch per day)
    const EPOCHS_PER_YEAR = 365;
    const estimatedAnnualRewards = averagePerEpoch.times(EPOCHS_PER_YEAR);
    
    // Calculate rate based on average stake (if available)
    let annualRate = 0;
    if (rewards.length > 0 && rewards[0].validatorInfo && rewards[0].validatorInfo.stake) {
        const averageStake = new Big(rewards[0].validatorInfo.stake);
        annualRate = estimatedAnnualRewards.div(averageStake).times(100).toNumber();
    }

    return {
        totalRewards: totalRewards.toString(),
        totalRewardsFormatted: utils.format.formatNearAmount(totalRewards.toString()),
        averagePerEpoch: averagePerEpoch.toString(),
        averagePerEpochFormatted: utils.format.formatNearAmount(averagePerEpoch.toString()),
        estimatedAnnual: estimatedAnnualRewards.toString(),
        estimatedAnnualFormatted: utils.format.formatNearAmount(estimatedAnnualRewards.toString()),
        annualRate: annualRate,
        epochCount: rewards.length
    };
}

/**
 * Calculate efficiency metrics
 * @param {Array} rewards - Successful reward records
 * @param {Array} missedRewards - Missed reward records
 * @returns {Object} - Efficiency metrics
 */
function calculateEfficiencyMetrics(rewards, missedRewards) {
    const totalEpochs = rewards.length + missedRewards.length;
    const successfulEpochs = rewards.length;
    const missedEpochs = missedRewards.length;
    
    const efficiency = totalEpochs > 0 ? (successfulEpochs / totalEpochs) * 100 : 0;
    
    const totalEarnedRewards = rewards.reduce((sum, reward) => 
        sum.plus(new Big(reward.rewardAmount)), new Big(0)
    );
    
    const totalMissedRewards = missedRewards.reduce((sum, missed) => 
        sum.plus(new Big(missed.missedAmount || '0')), new Big(0)
    );
    
    const potentialTotalRewards = totalEarnedRewards.plus(totalMissedRewards);
    const rewardEfficiency = potentialTotalRewards.gt(0) ? 
        totalEarnedRewards.div(potentialTotalRewards).times(100).toNumber() : 100;

    return {
        epochs: {
            total: totalEpochs,
            successful: successfulEpochs,
            missed: missedEpochs,
            efficiency: efficiency.toFixed(2)
        },
        rewards: {
            earned: {
                amount: totalEarnedRewards.toString(),
                formatted: utils.format.formatNearAmount(totalEarnedRewards.toString())
            },
            missed: {
                amount: totalMissedRewards.toString(),
                formatted: utils.format.formatNearAmount(totalMissedRewards.toString())
            },
            potential: {
                amount: potentialTotalRewards.toString(),
                formatted: utils.format.formatNearAmount(potentialTotalRewards.toString())
            },
            efficiency: rewardEfficiency.toFixed(2)
        }
    };
}

/**
 * Convert yoctoNEAR to NEAR with formatting options
 * @param {string} yoctoAmount - Amount in yoctoNEAR
 * @param {number} decimals - Number of decimal places
 * @returns {string} - Formatted NEAR amount
 */
function formatNearAmount(yoctoAmount, decimals = 2) {
    try {
        const nearAmount = utils.format.formatNearAmount(yoctoAmount);
        const num = parseFloat(nearAmount);
        return num.toFixed(decimals);
    } catch (error) {
        console.error('Error formatting NEAR amount:', error);
        return '0.00';
    }
}

/**
 * Convert NEAR to yoctoNEAR
 * @param {string} nearAmount - Amount in NEAR
 * @returns {string} - Amount in yoctoNEAR
 */
function parseNearAmount(nearAmount) {
    try {
        return utils.format.parseNearAmount(nearAmount);
    } catch (error) {
        console.error('Error parsing NEAR amount:', error);
        return '0';
    }
}

/**
 * Calculate time-based statistics
 * @param {Array} records - Array of records with timestamps
 * @param {number} days - Number of days to look back
 * @returns {Object} - Time-based statistics
 */
function calculateTimeBasedStats(records, days = 30) {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - days);
    
    const recentRecords = records.filter(record => 
        new Date(record.timestamp) > cutoffDate
    );
    
    const totalAmount = recentRecords.reduce((sum, record) => 
        sum.plus(new Big(record.rewardAmount || record.missedAmount || '0')), new Big(0)
    );
    
    const averagePerDay = recentRecords.length > 0 ? 
        totalAmount.div(days) : new Big(0);
    
    return {
        period: `${days} days`,
        recordCount: recentRecords.length,
        totalAmount: {
            yocto: totalAmount.toString(),
            near: formatNearAmount(totalAmount.toString())
        },
        averagePerDay: {
            yocto: averagePerDay.toString(),
            near: formatNearAmount(averagePerDay.toString())
        },
        averagePerRecord: recentRecords.length > 0 ? {
            yocto: totalAmount.div(recentRecords.length).toString(),
            near: formatNearAmount(totalAmount.div(recentRecords.length).toString())
        } : {
            yocto: '0',
            near: '0.00'
        }
    };
}

module.exports = {
    calculateRewardAmount,
    calculateMissedReward,
    calculatePerformanceMetrics,
    calculateAnnualRewardRate,
    calculateEfficiencyMetrics,
    formatNearAmount,
    parseNearAmount,
    calculateTimeBasedStats
};