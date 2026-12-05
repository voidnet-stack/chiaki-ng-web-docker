# Upstream Attribution

This repository provides unofficial Docker packaging
for Chiaki-NG Web.

## Upstream Projects

- Chiaki-NG Web
  https://github.com/CSystem77/Chiaki-NG-Web

- Chiaki-ng
  https://github.com/streetpea/chiaki-ng

- Original Chiaki
  https://github.com/thestr4ng3r/chiaki

## Licensing

Chiaki-NG Web is licensed under the GNU Affero
General Public License v3.0.

Original copyright notices and applicable third-party
licences remain in effect.

This packaging project is independent and is not
affiliated with or endorsed by the upstream developers
or Sony Interactive Entertainment.

## Docker Packaging

Docker packaging and deployment configuration are
maintained by voidnet-stack.

## Packaging Modifications

This build applies patches/0001-direct-lan-allowlist.patch to upstream
revision 70669b47a16376768001db229e3e8c3baf3e5238 before compilation.
It adds an opt-in direct LAN console policy to the proxy and includes
the policy module in the WebAssembly build output. The policy is a
voidnet-stack packaging feature, not an upstream environment option.

The corresponding source archive contains both the modified application
and the patch, tests, documentation and Docker build instructions.
