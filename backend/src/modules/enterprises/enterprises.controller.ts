import { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';
import { success, error } from '../../utils/response';
import { isAuthError, requireAuth } from '../../utils/auth';
import * as enterprisesService from './enterprises.service';
import * as apiKeysService from '../api-keys/api-keys.service';
import * as authService from '../auth/auth.service';
import * as researchService from '../research';
import { getRequestOrigin } from '../../utils/request';
import { denyUnlessAdmin } from '../auth/admin-guard';

export const handleEnterprisesRoutes = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
    const { httpMethod, path } = event;
    const origin = getRequestOrigin(event);

    try {
        // All enterprises routes require authentication
        let user;
        try {
            const decoded = await requireAuth(event);
            user = await authService.getMe(decoded.sub);
        } catch (authError: unknown) {
            const authErrorMessage = authError instanceof Error ? authError.message : 'Authentication failed';
            if (isAuthError(authError)) {
                return error(authErrorMessage, authError.statusCode, undefined, origin);
            }
            throw authError;
        }

        if (httpMethod !== 'GET') {
            const denied = denyUnlessAdmin(user, event, origin);
            if (denied) return denied;
        }

        // GET /enterprises
        if (path === '/enterprises' && httpMethod === 'GET') {
            const enterprises = await enterprisesService.list();
            return success({ enterprises }, 200, undefined, origin);
        }

        // POST /enterprises
        if (path === '/enterprises' && httpMethod === 'POST') {
            const body = JSON.parse(event.body || '{}');
            const enterprise = await enterprisesService.create(body, user.id);
            return success({ enterprise }, 201, undefined, origin);
        }

        // GET /enterprises/:id/researches
        const researchesMatch = path.match(/^\/enterprises\/([^\/]+)\/researches$/);
        if (researchesMatch && httpMethod === 'GET') {
            const enterpriseId = researchesMatch[1];
            const researches = await researchService.listByEnterprise(enterpriseId, user.id, user.role);
            return success({ researches }, 200, undefined, origin);
        }

        const apiKeysMatch = path.match(/^\/enterprises\/([^/]+)\/api-keys(?:\/([^/]+))?$/);
        if (apiKeysMatch) {
            return await handleApiKeyRoutes(event, { enterpriseId: apiKeysMatch[1], apiKeyId: apiKeysMatch[2], user, origin });
        }

        // GET /enterprises/:id
        const getMatch = path.match(/^\/enterprises\/([^\/]+)$/);
        if (getMatch && httpMethod === 'GET') {
            const id = getMatch[1];
            try {
                const enterprise = await enterprisesService.getById(id);
                return success({ enterprise }, 200, undefined, origin);
            } catch (err: unknown) {
                const errorMessage = err instanceof Error ? err.message : 'Unknown error';
                if (errorMessage.includes('not found')) {
                    return error('Enterprise not found', 404, undefined, origin);
                }
                throw err;
            }
        }

        // PUT /enterprises/:id
        const putMatch = path.match(/^\/enterprises\/([^\/]+)$/);
        if (putMatch && httpMethod === 'PUT') {
            const id = putMatch[1];
            const body = JSON.parse(event.body || '{}');
            const enterprise = await enterprisesService.update(id, body);
            return success({ enterprise }, 200, undefined, origin);
        }

        // DELETE /enterprises/:id
        const deleteMatch = path.match(/^\/enterprises\/([^\/]+)$/);
        if (deleteMatch && httpMethod === 'DELETE') {
            const id = deleteMatch[1];
            const result = await enterprisesService.deleteEnterprise(id);
            return success(result, 200, undefined, origin);
        }

        return error('Route not found', 404, undefined, origin);
    } catch (err: unknown) {
        const errorMessage = err instanceof Error ? err.message : 'Unknown error';
        console.error('Enterprises controller error:', err);

        if (errorMessage === 'Invalid or expired token' || errorMessage === 'No authorization header' || errorMessage === 'No token provided') {
            return error(errorMessage, 401, undefined, origin);
        }

        return error(errorMessage || 'Internal server error', 500, undefined, origin);
    }
};

const API_KEY_NAME_MAX_LENGTH = 100;

interface ApiKeyRouteContext {
    enterpriseId: string;
    apiKeyId?: string;
    user: { id: string; role: string };
    origin: string | null;
}

const handleApiKeyRoutes = async (
    event: APIGatewayProxyEvent,
    { enterpriseId, apiKeyId, user, origin }: ApiKeyRouteContext,
): Promise<APIGatewayProxyResult> => {
    const denied = denyUnlessAdmin(user, event, origin);
    if (denied) return denied;

    try {
        await enterprisesService.getById(enterpriseId);
    } catch (err: unknown) {
        if (err instanceof Error && err.message === 'Enterprise not found') {
            return error(`Enterprise ${enterpriseId} not found`, 404, undefined, origin);
        }
        throw err;
    }

    if (!apiKeyId && event.httpMethod === 'GET') {
        return success({ apiKeys: await apiKeysService.listApiKeys(enterpriseId) }, 200, undefined, origin);
    }

    if (!apiKeyId && event.httpMethod === 'POST') {
        const { name } = JSON.parse(event.body || '{}') as { name?: unknown };
        const trimmedName = typeof name === 'string' ? name.trim() : '';
        if (!trimmedName || trimmedName.length > API_KEY_NAME_MAX_LENGTH) {
            return error(`Field "name" is required, max ${API_KEY_NAME_MAX_LENGTH} characters`, 400, undefined, origin);
        }
        console.info(JSON.stringify({ event: 'api_key_created', enterpriseId, userId: user.id }));
        return success(await apiKeysService.createApiKey(enterpriseId, trimmedName, user.id), 201, undefined, origin);
    }

    if (apiKeyId && event.httpMethod === 'DELETE') {
        const isRevoked = await apiKeysService.revokeApiKey(enterpriseId, apiKeyId);
        if (!isRevoked) return error(`Active API key ${apiKeyId} not found for enterprise ${enterpriseId}`, 404, undefined, origin);
        console.info(JSON.stringify({ event: 'api_key_revoked', enterpriseId, apiKeyId, userId: user.id }));
        return success({ revoked: true }, 200, undefined, origin);
    }

    return error('Route not found', 404, undefined, origin);
};

