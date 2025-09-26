const fs = require('fs').promises;
const path = require('path');

class EpochDataCsvExporter {
    constructor() {
        this.dataDir = path.join(process.cwd(), 'data');
        this.reportsDir = path.join(process.cwd(), 'reports');
    }

    async exportToCsv() {
        try {
            // Read the epoch staked balances data
            const epochDataPath = path.join(this.dataDir, 'epoch_staked_balances.json');
            const rawData = await fs.readFile(epochDataPath, 'utf8');
            const epochData = JSON.parse(rawData);

            console.log('📊 Exporting epoch data to CSV...');

            // Create CSV data
            const csvRows = [];
            
            // CSV Headers
            const headers = [
                'Epoch',
                'Epoch_Start_Block',
                'Epoch_End_Block',
                'Account_ID',
                'Staked_Balance_NEAR',
                'Nonstaked_Balance_NEAR',
                'Total_Balance_NEAR',
                'Previous_Epoch_Staked_Balance',
                'Staked_Balance_Change',
                'Balance_Status',
                'Block_Height',
                'Block_Date',
                'Block_Timestamp',
                'Update_Reason'
            ];
            csvRows.push(headers.join(','));

            // Process each epoch
            const epochNums = Object.keys(epochData).map(Number).sort((a, b) => a - b);
            
            epochNums.forEach(epochNum => {
                const epoch = epochData[epochNum];
                
                Object.entries(epoch.accounts).forEach(([accountId, accountData]) => {
                    const row = [
                        epochNum,
                        epoch.epochStartBlock,
                        epoch.epochEndBlock,
                        accountId,
                        accountData.stakedBalanceNear || 0,
                        accountData.nonstakedBalanceNear || 0,
                        accountData.totalBalanceNear || 0,
                        accountData.prevEpochStakedBalance || 0,
                        accountData.stakedBalanceChange || 0,
                        accountData.balanceStatus || 'UNKNOWN',
                        accountData.blockHeight || '',
                        accountData.blockDate ? (typeof accountData.blockDate === 'object' ? accountData.blockDate.value : accountData.blockDate) : '',
                        accountData.blockTimestamp ? (typeof accountData.blockTimestamp === 'object' ? accountData.blockTimestamp.value : accountData.blockTimestamp) : '',
                        accountData.updateReason || ''
                    ];
                    csvRows.push(row.join(','));
                });
            });

            // Save CSV file
            await fs.mkdir(this.reportsDir, { recursive: true });
            const csvPath = path.join(this.reportsDir, 'epoch_staked_balances_export.csv');
            await fs.writeFile(csvPath, csvRows.join('\n'));

            console.log(`✅ CSV export completed: ${csvPath}`);
            console.log(`📊 Total records: ${csvRows.length - 1} (excluding header)`);

            // Create summary CSV
            await this.createSummaryCsv(epochData, epochNums);
            
            // Create validator pool growth CSV
            await this.createPoolGrowthCsv(epochData, epochNums);
            
            return csvPath;
            
        } catch (error) {
            console.error('❌ Failed to export CSV:', error);
            throw error;
        }
    }

    async createSummaryCsv(epochData, epochNums) {
        const summaryRows = [];
        const summaryHeaders = [
            'Epoch',
            'npro_validator_Staked_NEAR',
            'npro_poolv1_Staked_NEAR',
            'npro_validator_Change',
            'npro_poolv1_Change',
            'Pool_Growth_NEAR',
            'Pool_Growth_Percent',
            'Validator_Reward_Status'
        ];
        summaryRows.push(summaryHeaders.join(','));

        epochNums.forEach((epochNum, index) => {
            const epoch = epochData[epochNum];
            const validatorAcc = epoch.accounts['npro-validator.near'] || {};
            const poolAcc = epoch.accounts['npro.poolv1.near'] || {};
            
            // Calculate pool growth percentage
            const poolGrowthPercent = index > 0 && poolAcc.prevEpochStakedBalance > 0 
                ? ((poolAcc.stakedBalanceChange || 0) / poolAcc.prevEpochStakedBalance * 100).toFixed(4)
                : '0.0000';

            const row = [
                epochNum,
                validatorAcc.stakedBalanceNear || 0,
                poolAcc.stakedBalanceNear || 0,
                validatorAcc.stakedBalanceChange || 0,
                poolAcc.stakedBalanceChange || 0,
                poolAcc.stakedBalanceChange || 0,
                poolGrowthPercent,
                validatorAcc.balanceStatus || 'NO_DATA'
            ];
            summaryRows.push(row.join(','));
        });

        const summaryPath = path.join(this.reportsDir, 'epoch_summary.csv');
        await fs.writeFile(summaryPath, summaryRows.join('\n'));
        console.log(`✅ Summary CSV created: ${summaryPath}`);
    }

    async createPoolGrowthCsv(epochData, epochNums) {
        const growthRows = [];
        const growthHeaders = [
            'Epoch',
            'Block_Range',
            'Pool_Total_Staked_NEAR',
            'Epoch_Growth_NEAR',
            'Growth_Rate_Percent',
            'Cumulative_Growth_NEAR',
            'Days_Since_Start'
        ];
        growthRows.push(growthHeaders.join(','));

        let cumulativeGrowth = 0;
        const startEpoch = epochNums[0];

        epochNums.forEach((epochNum, index) => {
            const epoch = epochData[epochNum];
            const poolAcc = epoch.accounts['npro.poolv1.near'] || {};
            
            const epochGrowth = poolAcc.stakedBalanceChange || 0;
            cumulativeGrowth += epochGrowth;
            
            const growthRate = index > 0 && poolAcc.prevEpochStakedBalance > 0 
                ? ((epochGrowth / poolAcc.prevEpochStakedBalance) * 100).toFixed(4)
                : '0.0000';
            
            // Approximate days (each epoch is ~12 hours)
            const daysSinceStart = ((epochNum - startEpoch) * 0.5).toFixed(1);
            
            const blockRange = `${epoch.epochStartBlock}-${epoch.epochEndBlock}`;
            
            const row = [
                epochNum,
                blockRange,
                poolAcc.stakedBalanceNear || 0,
                epochGrowth,
                growthRate,
                cumulativeGrowth,
                daysSinceStart
            ];
            growthRows.push(row.join(','));
        });

        const growthPath = path.join(this.reportsDir, 'pool_growth_analysis.csv');
        await fs.writeFile(growthPath, growthRows.join('\n'));
        console.log(`✅ Pool growth CSV created: ${growthPath}`);
    }

    async run() {
        try {
            console.log('🚀 Starting CSV export...');
            await this.exportToCsv();
            console.log('✅ All CSV exports completed successfully!');
        } catch (error) {
            console.error('❌ CSV export failed:', error);
        }
    }
}

// Run the exporter
if (require.main === module) {
    const exporter = new EpochDataCsvExporter();
    exporter.run();
}

module.exports = EpochDataCsvExporter;