const table = (modelName: string) => ({ modelName });

export const options = {
  models: {
    user: table('auth_users'),
    session: table('auth_sessions'),
    account: table('auth_logins'),
    verification: table('auth_checks'),
  },
  passkey: { passkey: table('auth_passkeys') },
  jwt: { jwks: table('auth_jwks') },
  oauth: {
    oauthClient: table('auth_oauth_clients'),
    oauthResource: table('auth_oauth_resources'),
    oauthClientResource: table('auth_oauth_client_resources'),
    oauthRefreshToken: table('auth_oauth_refresh_tokens'),
    oauthAccessToken: table('auth_oauth_access_tokens'),
    oauthConsent: table('auth_oauth_consents'),
    oauthClientAssertion: table('auth_oauth_assertions'),
  },
};
