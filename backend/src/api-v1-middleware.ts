import rateLimit from 'express-rate-limit';
import type { NextFunction, Request, Response } from 'express';
import { readClientAddress } from './public-rate-limit';

const API_V1_REQUESTS_PER_MINUTE = 120;

export const API_V1_CORS_HEADERS: Record<string, string> = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Api-Key',
    'Access-Control-Max-Age': '86400',
};

export const API_V1_PATHS = ['/api/v1', '/v1'];

export const apiV1Cors = (req: Request, res: Response, next: NextFunction): void => {
    res.set(API_V1_CORS_HEADERS);
    if (req.method === 'OPTIONS') {
        res.sendStatus(204);
        return;
    }
    next();
};

const readApiKeyOrAddress = (req: Request): string => {
    const apiKey = req.headers['x-api-key'];
    return typeof apiKey === 'string' && apiKey ? `key:${apiKey}` : `ip:${readClientAddress(req)}`;
};

export const apiV1RateLimit = rateLimit({
    windowMs: 60_000,
    limit: API_V1_REQUESTS_PER_MINUTE,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: readApiKeyOrAddress,
    validate: { xForwardedForHeader: false },
    handler: (req, res) => {
        console.warn(JSON.stringify({ event: 'api_v1_rate_limited', path: req.path }));
        res.status(429).json({ message: `Too many requests to ${req.path}: the limit is ${API_V1_REQUESTS_PER_MINUTE} per minute per API key, retry in a minute` });
    },
});
