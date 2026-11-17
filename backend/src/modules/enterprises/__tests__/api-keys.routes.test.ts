import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { APIGatewayProxyEvent } from 'aws-lambda';

vi.mock('../../../config/database', () => ({ default: { query: vi.fn().mockResolvedValue({ rows: [] }) } }));
vi.mock('../../../utils/auth', () => ({
    requireAuth: vi.fn().mockResolvedValue({ sub: 's1' }),
    isAuthError: vi.fn().mockReturnValue(false),
}));
vi.mock('../../auth/auth.service', () => ({ getMe: vi.fn() }));
vi.mock('../enterprises.service', () => ({ getById: vi.fn() }));
vi.mock('../../api-keys/api-keys.service', () => ({
    listApiKeys: vi.fn().mockResolvedValue([]),
    createApiKey: vi.fn().mockResolvedValue({ apiKey: { id: 'k1' }, plaintextKey: 'emx_secret' }),
    revokeApiKey: vi.fn(),
}));

import { handleEnterprisesRoutes } from '../enterprises.controller';
import { getMe } from '../../auth/auth.service';
import * as enterprisesService from '../enterprises.service';
import * as apiKeysService from '../../api-keys/api-keys.service';

const event = (httpMethod: string, path: string, body?: unknown) =>
    ({ httpMethod, path, headers: {}, body: body ? JSON.stringify(body) : null }) as unknown as APIGatewayProxyEvent;

const asAdmin = () => vi.mocked(getMe).mockResolvedValue({ id: 'u1', role: 'admin' } as never);

describe('enterprise API key routes', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        vi.spyOn(console, 'info').mockImplementation(() => undefined);
        vi.mocked(enterprisesService.getById).mockResolvedValue({ id: 'e1' } as never);
    });

    it('hides API keys from researchers, including listing', async () => {
        vi.mocked(getMe).mockResolvedValue({ id: 'u2', role: 'researcher' } as never);

        const response = await handleEnterprisesRoutes(event('GET', '/enterprises/e1/api-keys'));

        expect(response.statusCode).toBe(403);
        expect(apiKeysService.listApiKeys).not.toHaveBeenCalled();
    });

    it('creates a key for an admin and returns the plaintext once', async () => {
        asAdmin();

        const response = await handleEnterprisesRoutes(event('POST', '/enterprises/e1/api-keys', { name: '  Prod  ' }));

        expect(response.statusCode).toBe(201);
        expect(apiKeysService.createApiKey).toHaveBeenCalledWith('e1', 'Prod', 'u1');
        expect(JSON.parse(response.body)).toMatchObject({ plaintextKey: 'emx_secret' });
    });

    it('rejects a missing name with 400', async () => {
        asAdmin();

        const response = await handleEnterprisesRoutes(event('POST', '/enterprises/e1/api-keys', { name: ' ' }));

        expect(response.statusCode).toBe(400);
        expect(apiKeysService.createApiKey).not.toHaveBeenCalled();
    });

    it('returns 404 for an unknown enterprise', async () => {
        asAdmin();
        vi.mocked(enterprisesService.getById).mockRejectedValue(new Error('Enterprise not found'));

        const response = await handleEnterprisesRoutes(event('GET', '/enterprises/missing/api-keys'));

        expect(response.statusCode).toBe(404);
    });

    it('returns 404 when revoking a key that is not active for that enterprise', async () => {
        asAdmin();
        vi.mocked(apiKeysService.revokeApiKey).mockResolvedValue(false);

        const response = await handleEnterprisesRoutes(event('DELETE', '/enterprises/e1/api-keys/k9'));

        expect(response.statusCode).toBe(404);
        expect(apiKeysService.revokeApiKey).toHaveBeenCalledWith('e1', 'k9');
    });
});
