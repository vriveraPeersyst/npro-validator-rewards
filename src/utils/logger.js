const winston = require('winston');
const path = require('path');

// Define custom log levels and colors
const customLevels = {
    levels: {
        error: 0,
        warn: 1,
        info: 2,
        debug: 3,
        verbose: 4
    },
    colors: {
        error: 'red',
        warn: 'yellow',
        info: 'green',
        debug: 'blue',
        verbose: 'magenta'
    }
};

// Add colors to winston
winston.addColors(customLevels.colors);

// Create logs directory if it doesn't exist
const fs = require('fs');
const logsDir = path.join(__dirname, '../../logs');
if (!fs.existsSync(logsDir)) {
    fs.mkdirSync(logsDir, { recursive: true });
}

// Define log format
const logFormat = winston.format.combine(
    winston.format.timestamp({
        format: 'YYYY-MM-DD HH:mm:ss'
    }),
    winston.format.errors({ stack: true }),
    winston.format.printf(({ timestamp, level, message, stack, ...meta }) => {
        let logMessage = `${timestamp} [${level.toUpperCase()}]: ${message}`;
        
        // Add stack trace for errors
        if (stack) {
            logMessage += `\n${stack}`;
        }
        
        // Add metadata if present
        if (Object.keys(meta).length > 0) {
            logMessage += `\n${JSON.stringify(meta, null, 2)}`;
        }
        
        return logMessage;
    })
);

// Console format with colors
const consoleFormat = winston.format.combine(
    winston.format.colorize({ all: true }),
    winston.format.timestamp({
        format: 'HH:mm:ss'
    }),
    winston.format.printf(({ timestamp, level, message, stack }) => {
        let logMessage = `${timestamp} [${level}]: ${message}`;
        if (stack) {
            logMessage += `\n${stack}`;
        }
        return logMessage;
    })
);

// Create the logger
const logger = winston.createLogger({
    levels: customLevels.levels,
    level: process.env.LOG_LEVEL || 'info',
    format: logFormat,
    defaultMeta: { service: 'npro-validator-rewards' },
    transports: [
        // Write all logs to combined.log
        new winston.transports.File({
            filename: path.join(logsDir, 'error.log'),
            level: 'error',
            maxsize: 10 * 1024 * 1024, // 10MB
            maxFiles: 5
        }),
        
        // Write all logs to combined.log
        new winston.transports.File({
            filename: path.join(logsDir, 'combined.log'),
            maxsize: 10 * 1024 * 1024, // 10MB
            maxFiles: 5
        }),
        
        // Write validator-specific logs
        new winston.transports.File({
            filename: path.join(logsDir, 'validator.log'),
            level: 'info',
            maxsize: 5 * 1024 * 1024, // 5MB
            maxFiles: 3,
            format: winston.format.combine(
                logFormat,
                winston.format.printf(({ timestamp, level, message, ...meta }) => {
                    // Only log validator-related messages
                    if (message.toLowerCase().includes('validator') || 
                        message.toLowerCase().includes('reward') ||
                        message.toLowerCase().includes('epoch')) {
                        return `${timestamp} [${level.toUpperCase()}]: ${message}`;
                    }
                    return false;
                })
            )
        })
    ],
    
    // Handle uncaught exceptions
    exceptionHandlers: [
        new winston.transports.File({ 
            filename: path.join(logsDir, 'exceptions.log'),
            maxsize: 10 * 1024 * 1024,
            maxFiles: 3
        })
    ],
    
    // Handle unhandled promise rejections
    rejectionHandlers: [
        new winston.transports.File({ 
            filename: path.join(logsDir, 'rejections.log'),
            maxsize: 10 * 1024 * 1024,
            maxFiles: 3
        })
    ]
});

// Add console transport in development/debug mode
if (process.env.NODE_ENV !== 'production' || process.env.LOG_CONSOLE === 'true') {
    logger.add(new winston.transports.Console({
        format: consoleFormat,
        level: process.env.LOG_LEVEL || 'info'
    }));
}

// Add custom logging methods
logger.reward = (message, meta = {}) => {
    logger.info(`[REWARD] ${message}`, meta);
};

logger.epoch = (message, meta = {}) => {
    logger.info(`[EPOCH] ${message}`, meta);
};

logger.validator = (message, meta = {}) => {
    logger.info(`[VALIDATOR] ${message}`, meta);
};

logger.performance = (message, meta = {}) => {
    logger.info(`[PERFORMANCE] ${message}`, meta);
};

logger.missed = (message, meta = {}) => {
    logger.warn(`[MISSED] ${message}`, meta);
};

// Stream interface for morgan (HTTP logging)
logger.stream = {
    write: function(message) {
        logger.info(message.trim());
    }
};

// Utility function to create contextual logger
logger.child = (context) => {
    return {
        error: (message, meta = {}) => logger.error(message, { ...meta, context }),
        warn: (message, meta = {}) => logger.warn(message, { ...meta, context }),
        info: (message, meta = {}) => logger.info(message, { ...meta, context }),
        debug: (message, meta = {}) => logger.debug(message, { ...meta, context }),
        verbose: (message, meta = {}) => logger.verbose(message, { ...meta, context }),
        reward: (message, meta = {}) => logger.reward(message, { ...meta, context }),
        epoch: (message, meta = {}) => logger.epoch(message, { ...meta, context }),
        validator: (message, meta = {}) => logger.validator(message, { ...meta, context }),
        performance: (message, meta = {}) => logger.performance(message, { ...meta, context }),
        missed: (message, meta = {}) => logger.missed(message, { ...meta, context })
    };
};

// Performance timing utility
logger.time = (label) => {
    const startTime = Date.now();
    return {
        end: (message = '') => {
            const duration = Date.now() - startTime;
            logger.performance(`${label} completed in ${duration}ms${message ? ' - ' + message : ''}`);
            return duration;
        }
    };
};

// Log system information on startup
logger.info('Logger initialized', {
    level: logger.level,
    environment: process.env.NODE_ENV || 'development',
    logDirectory: logsDir,
    timestamp: new Date().toISOString()
});

module.exports = logger;