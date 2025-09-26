const Big = require('big.js');

class Reward {
    constructor(epochId, amount, timestamp, type = 'regular') {
        this.epochId = epochId;
        this.amount = amount; // in yoctoNEAR
        this.timestamp = timestamp;
        this.type = type; // regular, bonus, penalty
        this.blockHeight = null;
        this.transactionHash = null;
        this.validatorStake = null;
        this.performance = null;
        this.accountId = null;
    }

    setBlockInfo(blockHeight, transactionHash) {
        this.blockHeight = blockHeight;
        this.transactionHash = transactionHash;
    }

    setValidatorInfo(stake, performance) {
        this.validatorStake = stake;
        this.performance = performance;
    }

    setAccount(accountId) {
        this.accountId = accountId;
    }

    getAmountInNear() {
        try {
            const { utils } = require('near-api-js');
            return utils.format.formatNearAmount(this.amount);
        } catch (error) {
            return '0';
        }
    }

    getAmountFormatted(decimals = 2) {
        const nearAmount = this.getAmountInNear();
        return parseFloat(nearAmount).toFixed(decimals);
    }

    isSignificant(threshold = '1000000000000000000000000') { // 1 NEAR in yocto
        try {
            const amountBig = new Big(this.amount);
            const thresholdBig = new Big(threshold);
            return amountBig.gte(thresholdBig);
        } catch (error) {
            return false;
        }
    }

    getAge() {
        const now = new Date();
        const rewardTime = new Date(this.timestamp);
        const diffMs = now - rewardTime;
        
        const days = Math.floor(diffMs / (1000 * 60 * 60 * 24));
        const hours = Math.floor((diffMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
        const minutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
        
        if (days > 0) {
            return `${days}d ${hours}h ago`;
        } else if (hours > 0) {
            return `${hours}h ${minutes}m ago`;
        } else {
            return `${minutes}m ago`;
        }
    }

    validate() {
        const errors = [];
        
        if (!this.epochId) {
            errors.push('epochId is required');
        }
        
        if (!this.amount || this.amount === '0') {
            errors.push('amount must be greater than 0');
        }
        
        if (!this.timestamp) {
            errors.push('timestamp is required');
        }
        
        try {
            new Big(this.amount);
        } catch (error) {
            errors.push('amount must be a valid number');
        }
        
        return errors;
    }

    toJSON() {
        return {
            epochId: this.epochId,
            amount: this.amount,
            amountNear: this.getAmountInNear(),
            amountFormatted: this.getAmountFormatted(),
            timestamp: this.timestamp,
            type: this.type,
            blockHeight: this.blockHeight,
            transactionHash: this.transactionHash,
            validatorStake: this.validatorStake,
            validatorStakeFormatted: this.validatorStake ? 
                this.getAmountInNear.call({ amount: this.validatorStake }) : null,
            performance: this.performance,
            accountId: this.accountId,
            age: this.getAge(),
            isSignificant: this.isSignificant()
        };
    }

    static fromJSON(data) {
        const reward = new Reward(
            data.epochId,
            data.amount,
            data.timestamp,
            data.type
        );
        
        reward.blockHeight = data.blockHeight;
        reward.transactionHash = data.transactionHash;
        reward.validatorStake = data.validatorStake;
        reward.performance = data.performance;
        reward.accountId = data.accountId;
        
        return reward;
    }

    // Static methods for common operations
    static calculateTotal(rewards) {
        return rewards.reduce((total, reward) => 
            total.plus(new Big(reward.amount)), new Big('0')
        );
    }

    static filterByType(rewards, type) {
        return rewards.filter(reward => reward.type === type);
    }

    static filterByTimeRange(rewards, startTime, endTime) {
        return rewards.filter(reward => {
            const rewardTime = new Date(reward.timestamp);
            return rewardTime >= startTime && rewardTime <= endTime;
        });
    }

    static sortByTimestamp(rewards, ascending = false) {
        return rewards.sort((a, b) => {
            const timeA = new Date(a.timestamp);
            const timeB = new Date(b.timestamp);
            return ascending ? timeA - timeB : timeB - timeA;
        });
    }

    static groupByEpoch(rewards) {
        const grouped = {};
        rewards.forEach(reward => {
            if (!grouped[reward.epochId]) {
                grouped[reward.epochId] = [];
            }
            grouped[reward.epochId].push(reward);
        });
        return grouped;
    }
}

module.exports = Reward;