class Epoch {
    constructor(epochId, blockHeight, timestamp) {
        this.epochId = epochId;
        this.blockHeight = blockHeight;
        this.timestamp = timestamp;
        this.validatorInfo = null;
        this.rewards = [];
        this.performance = null;
        this.status = 'active'; // active, inactive, missed
    }

    setValidatorInfo(validatorInfo) {
        this.validatorInfo = validatorInfo;
        this.updateStatus();
    }

    addReward(reward) {
        this.rewards.push(reward);
    }

    setPerformance(performance) {
        this.performance = performance;
        this.updateStatus();
    }

    updateStatus() {
        if (!this.validatorInfo) {
            this.status = 'inactive';
        } else if (this.performance && this.performance.overall.ratio < 0.8) {
            this.status = 'poor_performance';
        } else if (this.rewards.length === 0) {
            this.status = 'missed';
        } else {
            this.status = 'active';
        }
    }

    getTotalRewards() {
        return this.rewards.reduce((total, reward) => 
            total + parseFloat(reward.amount), 0
        );
    }

    toJSON() {
        return {
            epochId: this.epochId,
            blockHeight: this.blockHeight,
            timestamp: this.timestamp,
            validatorInfo: this.validatorInfo,
            rewards: this.rewards,
            performance: this.performance,
            status: this.status,
            totalRewards: this.getTotalRewards()
        };
    }
}

module.exports = Epoch;