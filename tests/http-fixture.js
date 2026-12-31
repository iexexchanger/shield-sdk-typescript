/**
 * Model a successful response with the same version and content metadata as the service.
 * Individual tests can override these values to exercise envelope rejection.
 */
export function contractResponse(body, { headers, ...options } = {}) {
    return Response.json(body, { ...options, headers: { "X-Shield-Contract": "2.0", ...headers } });
}
