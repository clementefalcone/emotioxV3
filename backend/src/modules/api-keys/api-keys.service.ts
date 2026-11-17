import { createHash, randomBytes, randomUUID } from 'crypto';
import type { APIGatewayProxyEvent } from 'aws-lambda';
import pool from '../../config/database';
import { AuthError } from '../../utils/auth';

const KEY_PREFIX_LENGTH = 12;

export interface ApiKeySummary {
    id: string;
    name: string;
    keyPrefix: string;
    createdAt: string;
    lastUsedAt: string | null;
    revokedAt: string | null;
}

export interface ApiKeyPrincipal {
    apiKeyId: string;
    enterpriseId: string;
}

const hashKey = (plaintextKey: string): string => createHash('sha256').update(plaintextKey).digest('hex');

const generatePlaintextKey = (): string => `emx_${randomBytes(32).toString('base64url')}`;

const toSummary = (row: Record<string, unknown>): ApiKeySummary => ({
    id: row.id as string,
    name: row.name as string,
    keyPrefix: row.key_prefix as string,
    createdAt: row.created_at as string,
    lastUsedAt: (row.last_used_at as string | null) ?? null,
    revokedAt: (row.revoked_at as string | null) ?? null,
});

export const listApiKeys = async (enterpriseId: string): Promise<ApiKeySummary[]> => {
    const result = await pool.query(
        `SELECT id, name, key_prefix, created_at, last_used_at, revoked_at
         FROM api_keys WHERE enterprise_id = ? ORDER BY created_at DESC`,
        [enterpriseId],
    );
    return result.rows.map((row) => toSummary(row as Record<string, unknown>));
};

export const createApiKey = async (
    enterpriseId: string,
    name: string,
    createdBy: string,
): Promise<{ apiKey: ApiKeySummary; plaintextKey: string }> => {
    const id = randomUUID();
    const plaintextKey = generatePlaintextKey();
    const keyPrefix = plaintextKey.slice(0, KEY_PREFIX_LENGTH);
    await pool.query(
        `INSERT INTO api_keys (id, enterprise_id, name, key_prefix, key_hash, created_by) VALUES (?, ?, ?, ?, ?, ?)`,
        [id, enterpriseId, name, keyPrefix, hashKey(plaintextKey), createdBy],
    );
    const created = await pool.query(
        `SELECT id, name, key_prefix, created_at, last_used_at, revoked_at FROM api_keys WHERE id = ?`,
        [id],
    );
    return { apiKey: toSummary(created.rows[0] as Record<string, unknown>), plaintextKey };
};

export const revokeApiKey = async (enterpriseId: string, apiKeyId: string): Promise<boolean> => {
    const result = await pool.query(
        `UPDATE api_keys SET revoked_at = CURRENT_TIMESTAMP
         WHERE id = ? AND enterprise_id = ? AND revoked_at IS NULL`,
        [apiKeyId, enterpriseId],
    );
    return (result.rowCount ?? 0) > 0;
};

export const requireApiKey = async (event: Pick<APIGatewayProxyEvent, 'headers'>): Promise<ApiKeyPrincipal> => {
    const plaintextKey = event.headers['x-api-key']?.trim();
    if (!plaintextKey) throw new AuthError('Missing x-api-key header', 'NO_TOKEN');

    const result = await pool.query(
        `SELECT id, enterprise_id FROM api_keys WHERE key_hash = ? AND revoked_at IS NULL`,
        [hashKey(plaintextKey)],
    );
    const row = result.rows[0] as { id: string; enterprise_id: string } | undefined;
    if (!row) {
        console.warn(JSON.stringify({ event: 'api_key_rejected', keyPrefix: plaintextKey.slice(0, KEY_PREFIX_LENGTH) }));
        throw new AuthError('Invalid or revoked API key', 'INVALID_TOKEN');
    }

    await pool.query(`UPDATE api_keys SET last_used_at = CURRENT_TIMESTAMP WHERE id = ?`, [row.id]);
    return { apiKeyId: row.id, enterpriseId: row.enterprise_id };
};
