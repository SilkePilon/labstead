export const authTables = `
create table "auth_users" (
  "id" text not null primary key,
  "name" text not null,
  "email" text not null unique,
  "emailVerified" integer not null,
  "image" text,
  "createdAt" date not null,
  "updatedAt" date not null
);
create table "auth_sessions" (
  "id" text not null primary key,
  "expiresAt" date not null,
  "token" text not null unique,
  "createdAt" date not null,
  "updatedAt" date not null,
  "ipAddress" text,
  "userAgent" text,
  "userId" text not null references "auth_users" ("id") on delete cascade
);
create table "auth_logins" (
  "id" text not null primary key,
  "accountId" text not null,
  "providerId" text not null,
  "userId" text not null references "auth_users" ("id") on delete cascade,
  "accessToken" text,
  "refreshToken" text,
  "idToken" text,
  "accessTokenExpiresAt" date,
  "refreshTokenExpiresAt" date,
  "scope" text,
  "password" text,
  "createdAt" date not null,
  "updatedAt" date not null
);
create table "auth_checks" (
  "id" text not null primary key,
  "identifier" text not null,
  "value" text not null,
  "expiresAt" date not null,
  "createdAt" date not null,
  "updatedAt" date not null
);
create table "auth_passkeys" (
  "id" text not null primary key,
  "name" text,
  "publicKey" text not null,
  "userId" text not null references "auth_users" ("id") on delete cascade,
  "credentialID" text not null,
  "counter" integer not null,
  "deviceType" text not null,
  "backedUp" integer not null,
  "transports" text,
  "createdAt" date,
  "aaguid" text
);
create table "auth_jwks" (
  "id" text not null primary key,
  "publicKey" text not null,
  "privateKey" text not null,
  "createdAt" date not null,
  "expiresAt" date,
  "alg" text,
  "crv" text
);
create table "auth_oauth_clients" (
  "id" text not null primary key,
  "clientId" text not null unique,
  "clientSecret" text,
  "clientDiscoveryId" text,
  "disabled" integer,
  "skipConsent" integer,
  "enableEndSession" integer,
  "subjectType" text,
  "scopes" text,
  "clientCredentialsScopes" text,
  "userId" text references "auth_users" ("id") on delete cascade,
  "createdAt" date,
  "updatedAt" date,
  "name" text,
  "uri" text,
  "icon" text,
  "contacts" text,
  "tos" text,
  "policy" text,
  "softwareId" text,
  "softwareVersion" text,
  "softwareStatement" text,
  "redirectUris" text not null,
  "postLogoutRedirectUris" text,
  "backchannelLogoutUri" text,
  "backchannelLogoutSessionRequired" integer,
  "tokenEndpointAuthMethod" text,
  "applicationType" text,
  "jwks" text,
  "jwksUri" text,
  "grantTypes" text,
  "responseTypes" text,
  "requirePKCE" integer,
  "dpopBoundAccessTokens" integer,
  "referenceId" text,
  "metadata" text
);
create table "auth_oauth_resources" (
  "id" text not null primary key,
  "identifier" text not null unique,
  "name" text not null,
  "accessTokenTtl" integer,
  "refreshTokenTtl" integer,
  "signingAlgorithm" text,
  "signingKeyId" text,
  "allowedScopes" text,
  "customClaims" text,
  "dpopBoundAccessTokensRequired" integer,
  "disabled" integer,
  "createdAt" date,
  "updatedAt" date,
  "policyVersion" integer,
  "metadata" text
);
create table "auth_oauth_client_resources" (
  "id" text not null primary key,
  "clientId" text not null references "auth_oauth_clients" ("clientId") on delete cascade,
  "resourceId" text not null references "auth_oauth_resources" ("identifier") on delete cascade,
  "metadata" text,
  "createdAt" date
);
create table "auth_oauth_refresh_tokens" (
  "id" text not null primary key,
  "token" text not null unique,
  "clientId" text not null references "auth_oauth_clients" ("clientId") on delete cascade,
  "sessionId" text references "auth_sessions" ("id") on delete set null,
  "userId" text not null references "auth_users" ("id") on delete cascade,
  "referenceId" text,
  "authorizationCodeId" text,
  "resources" text,
  "requestedUserInfoClaims" text,
  "expiresAt" date not null,
  "createdAt" date not null,
  "revoked" date,
  "rotatedAt" date,
  "rotationReplayResponse" text,
  "rotationReplayExpiresAt" date,
  "authTime" date,
  "confirmation" text,
  "scopes" text not null
);
create table "auth_oauth_access_tokens" (
  "id" text not null primary key,
  "token" text not null unique,
  "clientId" text not null references "auth_oauth_clients" ("clientId") on delete cascade,
  "sessionId" text references "auth_sessions" ("id") on delete set null,
  "userId" text references "auth_users" ("id") on delete cascade,
  "referenceId" text,
  "authorizationCodeId" text,
  "resources" text,
  "requestedUserInfoClaims" text,
  "refreshId" text references "auth_oauth_refresh_tokens" ("id") on delete cascade,
  "expiresAt" date not null,
  "createdAt" date not null,
  "revoked" date,
  "confirmation" text,
  "scopes" text not null
);
create table "auth_oauth_consents" (
  "id" text not null primary key,
  "clientId" text not null references "auth_oauth_clients" ("clientId") on delete cascade,
  "userId" text references "auth_users" ("id") on delete cascade,
  "referenceId" text,
  "resources" text,
  "requestedUserInfoClaims" text,
  "scopes" text not null,
  "createdAt" date not null,
  "updatedAt" date not null
);
create table "auth_oauth_assertions" (
  "id" text not null primary key,
  "expiresAt" date not null
);
create index "auth_sessions_userId_idx" on "auth_sessions" ("userId");
create index "auth_logins_userId_idx" on "auth_logins" ("userId");
create index "auth_checks_identifier_idx" on "auth_checks" ("identifier");
create index "auth_passkeys_userId_idx" on "auth_passkeys" ("userId");
create index "auth_passkeys_credentialID_idx" on "auth_passkeys" ("credentialID");
create index "auth_oauth_clients_userId_idx" on "auth_oauth_clients" ("userId");
create index "auth_oauth_client_resources_clientId_idx" on "auth_oauth_client_resources" ("clientId");
create index "auth_oauth_client_resources_resourceId_idx" on "auth_oauth_client_resources" ("resourceId");
create index "auth_oauth_refresh_tokens_clientId_idx" on "auth_oauth_refresh_tokens" ("clientId");
create index "auth_oauth_refresh_tokens_sessionId_idx" on "auth_oauth_refresh_tokens" ("sessionId");
create index "auth_oauth_refresh_tokens_userId_idx" on "auth_oauth_refresh_tokens" ("userId");
create index "auth_oauth_refresh_tokens_authorizationCodeId_idx" on "auth_oauth_refresh_tokens" ("authorizationCodeId");
create index "auth_oauth_access_tokens_clientId_idx" on "auth_oauth_access_tokens" ("clientId");
create index "auth_oauth_access_tokens_sessionId_idx" on "auth_oauth_access_tokens" ("sessionId");
create index "auth_oauth_access_tokens_userId_idx" on "auth_oauth_access_tokens" ("userId");
create index "auth_oauth_access_tokens_authorizationCodeId_idx" on "auth_oauth_access_tokens" ("authorizationCodeId");
create index "auth_oauth_access_tokens_refreshId_idx" on "auth_oauth_access_tokens" ("refreshId");
create index "auth_oauth_consents_clientId_idx" on "auth_oauth_consents" ("clientId");
create index "auth_oauth_consents_userId_idx" on "auth_oauth_consents" ("userId");
create unique index "auth_oauth_client_resources_clientId_resourceId_uidx" on "auth_oauth_client_resources" ("clientId", "resourceId");
`;
