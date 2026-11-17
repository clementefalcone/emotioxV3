import { createHash } from 'crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockQuery = vi.fn();
vi.mock('../../../config/database', () => ({
    default: { query: (...args: unknown[]) => mockQuery(...args) },
}));

import { createApiKey, requireApiKey, revokeApiKey } from '../api-keys.service';

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

beforeEach(() => {
    mockQuery.mockReset();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('createApiKey', () => {
    it('stores only the hash and returns the plaintext key once', async () => {
        mockQuery
            .mockResolvedValueOnce({ rows: [], rowCount: 1 })
            .mockResolvedValueOnce({ rows: [{ id: 'k1', name: 'Prod', key_prefix: 'emx_abcdefgh', created_at: 'now', last_used_at: null, revoked_at: null }] });

        const { plaintextKey, apiKey } = await createApiKey('e1', 'Prod', 'u1');
        const insertParams = mockQuery.mock.calls[0][1] as string[];

        expect(plaintextKey).toMatch(/^emx_[A-Za-z0-9_-]{43}$/);
        expect(insertParams).not.toContain(plaintextKey);
        expect(insertParams[3]).toBe(plaintextKey.slice(0, 12));
        expect(insertParams[4]).toBe(sha256(plaintextKey));
        expect(apiKey).toEqual({ id: 'k1', name: 'Prod', keyPrefix: 'emx_abcdefgh', createdAt: 'now', lastUsedAt: null, revokedAt: null });
    });
});

describe('requireApiKey', () => {
    it('rejects a request without the x-api-key header', async () => {
        await expect(requireApiKey({ headers: {} })).rejects.toMatchObject({ statusCode: 401, code: 'NO_TOKEN' });
        expect(mockQuery).not.toHaveBeenCalled();
    });

    it('rejects an unknown or revoked key', async () => {
        mockQuery.mockResolvedValueOnce({ rows: [] });

        await expect(requireApiKey({ headers: { 'x-api-key': 'emx_unknown' } })).rejects.toMatchObject({ statusCode: 401, code: 'INVALID_TOKEN' });
        expect(mockQuery.mock.calls[0][0]).toContain('revoked_at IS NULL');
        expect(mockQuery.mock.calls[0][1]).toEqual([sha256('emx_unknown')]);
    });

    it('resolves the enterprise of an active key and records its use', async () => {
        mockQuery
            .mockResolvedValueOnce({ rows: [{ id: 'k1', enterprise_id: 'e1' }] })
            .mockResolvedValueOnce({ rows: [], rowCount: 1 });

        const principal = await requireApiKey({ headers: { 'x-api-key': 'emx_valid' } });

        expect(principal).toEqual({ apiKeyId: 'k1', enterpriseId: 'e1' });
        expect(mockQuery.mock.calls[1][0]).toContain('last_used_at');
    });
});

describe('revokeApiKey', () => {
    it('reports false when no active key of that enterprise matched', async () => {
        mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });

        expect(await revokeApiKey('e1', 'k-other')).toBe(false);
        expect(mockQuery.mock.calls[0][1]).toEqual(['k-other', 'e1']);
    });
});
