# Direct LAN console policy

This packaging-only feature is reviewed against Chiaki-NG Web commit
`70669b47a16376768001db229e3e8c3baf3e5238`. Inspect the complete change in
[`0001-direct-lan-allowlist.patch`](../patches/0001-direct-lan-allowlist.patch).

## Configuration and scope

Set `CHIAKI_DIRECT_LAN_HOSTS` on the server to one or more comma-separated,
canonical RFC1918 IPv4 console addresses. For example:

```yaml
environment:
  CHIAKI_DIRECT_LAN_HOSTS: "192.168.1.50,192.168.1.51"
```

Surrounding whitespace and duplicate entries are accepted. Empty or unset
configuration selects the original upstream behaviour. Any invalid entry
in a nonempty list stops startup before opening the database or listener.
Hostnames, CIDRs, wildcards, port suffixes, shortened/octal/hexadecimal IP
spellings, IPv6, loopback, link-local, public, multicast and broadcast
addresses are not supported. As a conservative check, last octets `.0`
and `.255` are also rejected, even where a particular subnet could use
them as hosts. Configure actual console unicast addresses, never subnet
broadcast addresses. Reserve these console addresses in DHCP.

The list is an instance-wide administrator policy, not a per-user list.
Authenticated users of the instance can access the listed console ports;
retain authentication and restrict who can sign in. It controls the
POSIX networking relay and console portcheck, not unrelated server
features such as the fixed PSN account lookup service or an OS firewall.

## Enabled-mode rules

| Operation | Allowed |
| --- | --- |
| Direct TCP portcheck | Listed console, TCP 9295 |
| Registration search | Listed console, UDP 9295 |
| Registration/session/control | Listed console, TCP 9295 |
| Media | Listed console, UDP 9296 and 9297 |
| Unicast discovery/wakeup | Listed console, UDP 987 or 9302 |
| Other TCP/UDP destinations or ports | Denied |
| DNS resolution through the relay | Denied; exact listed literals only |
| Home Proxy/agent upgrades and forwarding | Disabled |
| WAN, broadcast and multicast relay | Disabled, regardless of the WAN flag |

The ports come from `lib/src/regist.c`, `session.c`, `ctrl.c`,
`streamconnection.c`, the discovery definitions and `wasm/www/doc/en/ports.html`
at the pinned revision. No arbitrary high UDP range is opened.

The server checks actual `CONNECT`, connected `SEND`, explicit `SENDTO`
and implicit UDP creation paths, not just the UI. UDP receive traffic is
also filtered by source address and port. TCP sockets cannot be overwritten
or converted to UDP through duplicate socket/bind calls in this mode.
Malformed POSIX payload lengths are rejected. Nonblocking TCP denials emit
the error event expected by the WebAssembly client.

An allowed portcheck goes directly to the console even before it appears
in a saved profile. An unlisted address returns `direct_lan_denied` and
does not open a connection. Saving an address, claiming an Electron user
agent, selecting another WebSocket path or setting the WAN flag cannot
authorise it. Home Proxy traffic is otherwise opaque to this server, so
agent upgrades are rejected and the forwarding branch is disabled while
this mode is enabled.

The form accepts a successful direct portcheck for registration and
displays specific denied/unreachable LAN messages in English and French.
A successful portcheck confirms TCP 9295 only. Pairing also needs UDP
9295, and gameplay requires UDP media connectivity.

## Compatibility

No allowlist means the original upstream network policy and Home Proxy
paths remain in use, including upstream's broad RFC1918 and broadcast
permissions. This patch does not harden that default configuration.

Enabling the list deliberately narrows the entire relay to the configured
LAN consoles. Do not enable it on an instance that needs simultaneous
WAN consoles or Home Proxy users. Restart the container after changing
the list. Removing the list restores upstream behaviour and its broader
permissions.

No firewall, host-network mode, macvlan or Internet port forwarding is
introduced by this patch. The container still needs a working route to
the console. Routed VLAN discovery can fail; add the console manually.

## Validation

`node scripts/test.mjs --source /path/to/patched/upstream` runs:

- Policy parsing and TCP/UDP allow/deny matrices.
- The actual patched server process, HTTP authentication, isolation
  headers, portcheck, SQLite profiles and binary WebSocket relay.
- TCP/UDP echo traffic, connected and unconnected sends, forged
  destinations, DNS aliases, malformed frames, Electron/profile bypass
  attempts and all Home Proxy upgrade aliases.
- Default-mode portcheck, DNS, private relay and approved Home Proxy
  forwarding, plus registration-form gating and messages.

Local socket tests translate logical RFC1918 destinations to real loopback
echo listeners in a test-only child-process wrapper. Every requested
destination is recorded before translation. No fixture is loaded by the
production entrypoint. These checks do not contact a real PlayStation.

An optional native socket probe can also run on a test machine with a local
RFC1918 interface. It temporarily binds mock console TCP 80/9295/9296,
UDP 80/987/9295/9296/9297/9302 and a statistics listener on TCP 8081,
on that local address and loopback. Those ports must be free. It starts
the normal server entrypoint, uses no socket translation and cleans up
the child processes. It does not assign addresses or change firewall rules:

```bash
node scripts/native-smoke.mjs /path/to/patched/upstream YOUR_LOCAL_RFC1918_IP
```

CI runs the suite on Node.js 22 and 24, repeats it inside the built image,
and additionally runs the untouched production server on an isolated
Docker network. Two mock console containers listen on allowed and forbidden
ports. That check uses native TCP/UDP sockets with no translation, verifies
allowed traffic reaches the approved console, and verifies forbidden
traffic reaches neither mock console. CI also compiles the served WASM,
checks invalid-config startup, and checks that the source archive contains
the applied patch, runtime modules, build copies and all reproduction files.

CI must pass before publication. A physical console's PIN registration,
rest-mode wakeup, browser audio/video and sustained gameplay remain manual
deployment checks; transport fixtures do not establish those results.

## Build and source review

The Dockerfile checks the exact upstream revision, checks/applies the
patch, then builds WebAssembly. The CMake post-build copy includes
`direct-lan.mjs`, so both source and generated proxy entrypoints work.
The archive includes the modified application, patch, build recipe, tests,
CI and documentation. Updating the upstream pin requires a fresh source
review and rerunning these tests; a patch that merely applies is not
sufficient evidence of compatibility.
