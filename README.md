# NEAR Validator Rewards Tracker

A comprehensive monitoring and tracking system for NEAR Protocol validator rewards, specifically designed for tracking `npro.poolv1.near` validator pool rewards to the `npro-validator.near` account.

![NEAR Protocol](https://img.shields.io/badge/NEAR-Protocol-00D4AA)
![Node.js](https://img.shields.io/badge/Node.js-v16+-339933)
![License](https://img.shields.io/badge/License-MIT-blue)

## 🎯 Overview

This application provides real-time monitoring and historical tracking of validator rewards, missed rewards detection, balance snapshots, and comprehensive reporting for NEAR Protocol validators. It features automated epoch monitoring, REST API endpoints, and detailed analytics.

## ✨ Features

### Core Functionality
- 🔄 **Real-time Epoch Monitoring** - Automatic detection of epoch changes and validator status
- 💰 **Reward Tracking** - Monitors staking rewards and balance changes
- ⚠️ **Missed Reward Detection** - Identifies periods of missed rewards or poor performance
- 📊 **Balance Snapshots** - Captures account states at key moments
- 🏛️ **Validator Status Monitoring** - Tracks active/inactive validator status per epoch

### Data & Analytics
- 📈 **Performance Metrics** - Block production and chunk production performance
- 💎 **Reward Calculations** - APY-based reward estimates and missed reward calculations
- 📅 **Historical Analysis** - Archive RPC integration for historical data collection
- 📊 **CSV Export** - Export data to CSV for external analysis
- 🎨 **Comprehensive Reporting** - Automated report generation

### API & Integration
- 🌐 **REST API** - Full-featured API for external integrations
- 📱 **Health Monitoring** - System health checks and uptime tracking
- 🔧 **Configuration Management** - Environment-based configuration
- 📝 **Advanced Logging** - Multi-level logging with rotation

## 🚀 Quick Start

### Prerequisites
- Node.js v16.0.0 or higher
- npm or yarn package manager
- NEAR Protocol RPC access (mainnet/testnet)
- Archive RPC endpoint (optional, for historical data)

### Installation

1. **Clone the repository**
   ```bash
   git clone <repository-url>
   cd npro-validator-rewards
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **Configure environment**
   ```bash
   cp .env.example .env
   ```
   
   Edit `.env` with your configuration:
   ```env
   # Network Configuration
   NEAR_NETWORK=mainnet
   NEAR_RPC_URL=https://rpc.mainnet.near.org
   NEAR_ARCHIVE_RPC_URL=your-archive-rpc-url
   
   # Validator Accounts
   VALIDATOR_ACCOUNT=npro.poolv1.near
   REWARDS_ACCOUNT=npro-validator.near
   
   # Monitoring Settings
   CHECK_INTERVAL_MINUTES=60
   ENABLE_API=true
   PORT=3000
   
   # Logging
   LOG_LEVEL=info
   ```

4. **Start the application**
   ```bash
   npm start
   ```

### Development Mode
```bash
npm run dev
```

## 📖 Usage

### Basic Operation

Once started, the application will:
1. Connect to NEAR Protocol RPC endpoints
2. Initialize monitoring for the configured validator accounts
3. Begin epoch monitoring with the specified interval
4. Start the REST API server (if enabled)
5. Log all activities to console and log files

### Manual Commands

The application provides several npm scripts for various operations:

```bash
# Start the main monitoring application
npm start

# Development mode with auto-restart
npm run dev

# Export data to CSV format
node scripts/exportCsv.js

# Track historical rewards using archive RPC
npm run track-archive

# Run linting
npm run lint

# Format code
npm run format

# Run tests
npm test
```

### API Endpoints

When `ENABLE_API=true`, the following endpoints are available:

#### System Status
- `GET /api/status` - Application and monitoring status
- `GET /health` - Health check endpoint

#### Rewards & Performance
- `GET /api/rewards` - Complete rewards summary
- `GET /api/rewards/recent?count=10` - Recent rewards
- `GET /api/rewards/missed?count=10` - Recent missed rewards

#### Validator Information
- `GET /api/validator/info` - Current validator status and epoch info
- `GET /api/account/balance` - Current account balance
- `GET /api/account/balance/history?count=10` - Balance history
- `GET /api/account/balance/summary?count=10` - Formatted balance summary

#### Manual Operations
- `POST /api/balance/snapshot` - Capture manual balance snapshot
- `POST /api/check/force` - Force immediate epoch/rewards check

### Example API Usage

```bash
# Get current status
curl http://localhost:3000/api/status

# Get rewards summary
curl http://localhost:3000/api/rewards

# Get recent rewards
curl http://localhost:3000/api/rewards/recent?count=5

# Force a rewards check
curl -X POST http://localhost:3000/api/check/force
```

## 🏗️ Architecture

### Project Structure

```
npro-validator-rewards/
├── src/
│   ├── index.js                 # Main application entry point
│   ├── models/
│   │   ├── epoch.js            # Epoch data model
│   │   └── reward.js           # Reward data model
│   ├── services/
│   │   ├── nearApi.js          # NEAR Protocol API wrapper
│   │   ├── rewardTracker.js    # Reward tracking logic
│   │   └── epochMonitor.js     # Epoch monitoring service
│   └── utils/
│       ├── calculations.js     # Reward calculations and metrics
│       └── logger.js           # Logging utilities
├── scripts/
│   ├── archiveRpcTracker.js    # Historical data collection
│   └── exportCsv.js            # CSV export functionality
├── config/
│   └── networks.js             # Network configurations
├── data/                       # Generated data files
├── reports/                    # Generated reports and CSV exports
└── logs/                       # Application logs
```

### Core Components

#### 1. **NearApiService** (`src/services/nearApi.js`)
- NEAR Protocol RPC connection management
- Archive RPC support for historical data
- Account balance queries
- Validator information retrieval
- Block and epoch data access

#### 2. **RewardTracker** (`src/services/rewardTracker.js`)
- Monitors account balance changes
- Detects and records earned rewards
- Identifies missed reward periods
- Calculates expected vs. actual rewards
- Maintains reward history and statistics

#### 3. **EpochMonitor** (`src/services/epochMonitor.js`)
- Tracks epoch transitions
- Monitors validator status changes
- Captures performance metrics
- Triggers reward checks on epoch changes
- Maintains epoch-based historical data

#### 4. **Calculation Utils** (`src/utils/calculations.js`)
- APY-based reward calculations
- Performance metric calculations
- Statistical analysis functions
- Data formatting utilities

### Data Storage

The application stores data in JSON files within the `data/` directory:

- `rewards.json` - Recorded rewards with metadata
- `missed_rewards.json` - Missed reward periods and calculations
- `balance_snapshots.json` - Account balance history
- `archive_*.json` - Historical data from archive RPC queries

## 🔧 Configuration

### Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `NEAR_NETWORK` | `mainnet` | NEAR network (mainnet/testnet/betanet) |
| `NEAR_RPC_URL` | `https://rpc.mainnet.near.org` | Primary RPC endpoint |
| `NEAR_ARCHIVE_RPC_URL` | - | Archive RPC for historical data |
| `VALIDATOR_ACCOUNT` | `npro.poolv1.near` | Validator pool account to monitor |
| `REWARDS_ACCOUNT` | `npro-validator.near` | Account receiving rewards |
| `CHECK_INTERVAL_MINUTES` | `60` | Monitoring check frequency |
| `ENABLE_API` | `true` | Enable REST API server |
| `PORT` | `3000` | API server port |
| `LOG_LEVEL` | `info` | Logging level (error/warn/info/debug/verbose) |
| `ENABLE_ALERTS` | `false` | Enable alert notifications |
| `MISSED_REWARD_THRESHOLD` | `1000` | Threshold for missed reward alerts |

### Network Configurations

The application supports multiple NEAR networks through `config/networks.js`:

- **Mainnet** - Production NEAR network
- **Testnet** - Testing network
- **Betanet** - Beta testing network  
- **Localnet** - Local development network

## 📊 Data Export & Reporting

### CSV Export

Generate comprehensive CSV reports:

```bash
node scripts/exportCsv.js
```

This creates several CSV files in the `reports/` directory:
- `epoch_staked_balances_export.csv` - Detailed epoch-by-epoch data
- `epoch_summary.csv` - High-level summary by epoch
- `pool_growth_analysis.csv` - Validator pool growth analysis

### Historical Data Collection

Use archive RPC to collect historical data:

```bash
npm run track-archive
```

This script:
- Queries historical account states using archive RPC
- Processes data epoch-by-epoch
- Identifies historical rewards and missed rewards
- Generates comprehensive reports

### Report Generation

The application automatically generates text reports with:
- Summary statistics
- Detected rewards by epoch
- Potential missed reward periods
- Performance metrics
- Growth analysis

## 🔍 Monitoring & Alerting

### Logging

The application uses Winston for comprehensive logging:

- **Console Output** - Real-time monitoring information
- **File Logging** - Persistent logs with rotation
- **Structured Logging** - JSON-formatted log entries for parsing
- **Log Levels** - Configurable verbosity (error/warn/info/debug/verbose)

Log files are created in the `logs/` directory:
- `combined.log` - All log entries
- `error.log` - Error-level logs only
- `validator.log` - Validator-specific events
- `exceptions.log` - Unhandled exceptions
- `rejections.log` - Unhandled promise rejections

### Custom Log Methods

The logger provides specialized methods:
- `logger.reward()` - Reward-related events
- `logger.epoch()` - Epoch transition events
- `logger.validator()` - Validator status changes
- `logger.performance()` - Performance timing
- `logger.missed()` - Missed reward events

### Health Monitoring

Monitor application health through:
- `/health` endpoint - Basic health check
- Process uptime tracking
- Memory and CPU usage logging
- RPC connection status monitoring

## 🧪 Testing & Development

### Running Tests

```bash
npm test
```

### Code Quality

```bash
# Lint code
npm run lint

# Format code
npm run format
```

### Development Environment

For local development:

1. Set `LOG_CONSOLE=true` for console logging
2. Use `npm run dev` for auto-restart on changes
3. Enable debug logging with `LOG_LEVEL=debug`
4. Use testnet for safe testing: `NEAR_NETWORK=testnet`

## 🚨 Troubleshooting

### Common Issues

#### RPC Connection Errors
- **Symptom**: Connection timeouts or rate limiting
- **Solution**: Use archive RPC endpoints or implement backoff strategies
- **Check**: RPC URL configuration and network connectivity

#### Missing Historical Data
- **Symptom**: Incomplete reward history
- **Solution**: Run archive RPC tracker to backfill data
- **Command**: `npm run track-archive`

#### Missed Reward False Positives
- **Symptom**: Incorrectly flagged missed rewards
- **Solution**: Adjust missed reward threshold or calculation parameters
- **Check**: Validator status and staking parameters

#### API Endpoint Errors
- **Symptom**: 500 errors from API endpoints
- **Solution**: Check logs for specific error messages
- **Debug**: Enable debug logging and review validator account configuration

### Debug Mode

Enable comprehensive debugging:

```bash
LOG_LEVEL=debug LOG_CONSOLE=true npm start
```

This provides detailed information about:
- RPC requests and responses
- Balance calculations
- Epoch transitions
- Reward detection logic

## 📈 Performance Considerations

### Rate Limiting

The application implements rate limiting for RPC requests:
- Configurable delays between requests
- Exponential backoff on errors
- Archive RPC specific optimizations

### Memory Management

- JSON file-based storage for simplicity
- Automatic log file rotation
- Limited historical data retention
- Efficient Big.js usage for precise calculations

### Scaling Recommendations

For production deployments:
- Use dedicated archive RPC endpoints
- Implement database storage for large datasets
- Add horizontal scaling for multiple validator monitoring
- Use process managers like PM2 for reliability

## 🤝 Contributing

### Development Setup

1. Fork the repository
2. Create a feature branch: `git checkout -b feature-name`
3. Make your changes
4. Run tests: `npm test`
5. Submit a pull request

### Code Style

- Follow ESLint configuration
- Use Prettier for formatting
- Maintain comprehensive logging
- Add tests for new features

### Contribution Guidelines

- Document new features and configuration options
- Update README for significant changes
- Maintain backward compatibility where possible
- Follow semantic versioning for releases

## 📄 License

This project is licensed under the MIT License - see the LICENSE file for details.

## 🆘 Support

For issues, questions, or contributions:

1. **GitHub Issues** - Bug reports and feature requests
2. **Documentation** - Check this README and inline code comments
3. **Logs** - Review application logs for troubleshooting
4. **Community** - NEAR Protocol Discord and forums

## 🏷️ Version History

### v1.0.0
- Initial release
- Real-time reward tracking
- REST API implementation
- CSV export functionality
- Archive RPC integration
- Comprehensive logging system

---

**Built for the NEAR Protocol ecosystem** 🚀

*This tool is designed specifically for monitoring npro.poolv1.near validator rewards but can be adapted for other NEAR validators with minimal configuration changes.*