const audit = 'Datastore.Audit,Mapping.Audit,Pool.Audit,SDN.Audit,Sys.Audit,Sys.Syslog,VM.Audit';
const control = [
  'Datastore.AllocateSpace,Sys.Console,Sys.Modify,Sys.PowerMgmt,VM.Config.CPU,VM.Config.Disk',
  'VM.Config.Memory,VM.Config.Options,VM.Console,VM.Migrate,VM.PowerMgmt,VM.Replicate',
].join(',');

const access = (role: string, rights: string, agent: [old: string, now: string], token: string) =>
  `(
set -e
rights=${rights}${agent[0]}
pveum role list --output-format json | grep -q VM.GuestAgent.Audit && rights=${rights}${agent[1]}
pveum role add ${role} --privs "$rights" 2>/dev/null || pveum role modify ${role} --privs "$rights"
pveum user add labstead@pve --comment Labstead 2>/dev/null || true
pveum acl modify / --users labstead@pve --roles ${role}
pveum user token remove labstead@pve ${token} >/dev/null 2>&1 || true
pveum user token add labstead@pve ${token} --privsep 1 --output-format json > /dev/shm/labstead.json
pveum acl modify / --tokens 'labstead@pve!${token}' --roles ${role}
printf '\\nAPI token:\\nlabstead@pve!${token}=%s\\n' "$(sed 's/.*"value":"\\([^"]*\\)".*/\\1/' /dev/shm/labstead.json)"
rm /dev/shm/labstead.json
)`;

const ssh = `(
set -e
cd /dev/shm; rm -f labstead labstead.pub
ssh-keygen -q -t ed25519 -N '' -C labstead -f labstead
keys=$(grep -v ' labstead$' /root/.ssh/authorized_keys || true)
printf '%s\\n' "$keys" "$(cat labstead.pub)" > /root/.ssh/authorized_keys
printf '\\nSSH key:\\n'; cat labstead
rm labstead labstead.pub
)`;

export const commands = [
  {
    label: 'Read only',
    what: 'Shows everything and changes nothing',
    text: access('LabsteadRead', audit, ['', ',VM.GuestAgent.Audit'], 'read'),
  },
  {
    label: 'With control',
    what: 'Also starts, stops, moves and changes guests and nodes, and runs commands in virtual machines',
    text: access(
      'LabsteadControl',
      `${audit},${control}`,
      [',VM.Monitor', ',VM.GuestAgent.Audit,VM.GuestAgent.Unrestricted'],
      'control',
    ),
  },
  {
    label: 'SSH key',
    what: 'Optional. For updates, commands in containers and temperatures',
    text: ssh,
  },
];
