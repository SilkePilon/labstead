const rights = [
  'authentik_core.view_user',
  'authentik_core.view_application',
  'authentik_events.view_event',
  'authentik_outposts.view_outpost',
  'authentik_providers_proxy.view_proxyprovider',
  'authentik_rbac.view_system_info',
  ...['totp', 'webauthn', 'duo', 'sms', 'email'].map(
    (step) => `authentik_stages_authenticator_${step}.view_${step}device`,
  ),
];

const script = [
  'from authentik.core.models import Token, User',
  'from authentik.rbac.models import Role',
  'from guardian.shortcuts import assign_perm',
  "role, _ = Role.objects.get_or_create(name='labstead')",
  `[assign_perm(right, role) for right in '${rights.join(' ')}'.split()]`,
  "user, _ = User.objects.get_or_create(username='labstead', defaults=dict(name='Labstead', type='service_account'))",
  'user.roles.add(role)',
  "token, _ = Token.objects.get_or_create(identifier='labstead', defaults=dict(user=user, intent='api', expiring=False))",
].join('\n');

export const MAKE_TOKEN = `docker compose exec worker ak shell -c "${script}"`;
