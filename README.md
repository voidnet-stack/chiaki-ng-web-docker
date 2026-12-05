
# Chiaki-NG Web Docker

Unofficial Docker packaging and prebuilt container images for
[Chiaki-NG Web](https://github.com/CSystem77/Chiaki-NG-Web),
an open-source, browser-based PlayStation Remote Play client.

This project simplifies self-hosting Chiaki-NG Web without
requiring users to compile WebAssembly or install build
dependencies manually.

## Features

- PlayStation 4 and PlayStation 5 Remote Play
- Browser-based streaming
- WebAssembly-powered Chiaki client
- H.264 and H.265 video decoding via WebCodecs
- Physical gamepad support
- Built-in user authentication
- Persistent console registration and user settings
- SQLite database with persistent Docker storage
- Reverse proxy compatibility
- No external database required
- Optional direct LAN console allowlist for self-hosted deployments

## Architecture

```mermaid
flowchart LR
    A[Web Browser] <-->|HTTPS / WebSocket| B[Reverse Proxy]
    B <-->|HTTP / WebSocket| C[Chiaki-NG Web]
    C <-->|TCP / UDP| D[PlayStation 4 / 5]
```

## Requirements

- Docker Engine
- Docker Compose v2
- A compatible browser with WebAssembly and WebCodecs support
- Network connectivity between the Docker container and console
- HTTPS when accessing the application remotely

## Installation

Clone this repository:

```bash
git clone https://github.com/voidnet-stack/chiaki-ng-web-docker.git
cd chiaki-ng-web-docker
```

Create your environment configuration:

```bash
cp .env.example .env
```

Generate a secure session secret:

```bash
openssl rand -hex 32
```

Edit `.env` and configure your administrator credentials,
session secret and public URL.

Start the container:

```bash
docker compose up -d
```

View the application logs:

```bash
docker compose logs -f
```

For local access on the Docker host, open:

http://localhost:8080

## Configuration

| Variable | Default | Description |
| --- | --- | --- |
| `TZ` | `UTC` | Container timezone |
| `CHIAKI_PORT` | `8080` | Published HTTP port |
| `CHIAKI_ADMIN_USER` | `admin` | Administrator username |
| `CHIAKI_ADMIN_EMAIL` | None | Administrator email address |
| `CHIAKI_ADMIN_PASSWORD` | Required | Administrator password |
| `CHIAKI_SESSION_SECRET` | Required | Secure session secret |
| `CHIAKI_PUBLIC_ORIGIN` | `http://localhost:8080` | External application URL |
| `CHIAKI_DIRECT_LAN_HOSTS` | Empty | Optional comma-separated RFC1918 console IPv4 addresses; enables restricted direct LAN mode |

Authentication is enabled by default, and public account
registration is disabled.

Additional application settings are documented in the
[upstream configuration](https://github.com/CSystem77/Chiaki-NG-Web/blob/main/.env.example).

### Direct LAN consoles

For a server that can route to its consoles, an image built with this patch
can register and stream directly without a Home Proxy. For example:

```dotenv
CHIAKI_DIRECT_LAN_HOSTS=192.168.1.50
```

Use the console's exact IPv4 address in the add-console form, run its port
test, then enter the console's Remote Play link PIN and your account ID.
The allowlist applies to all users of this instance. It permits TCP 9295
and UDP 987, 9295, 9296, 9297 and 9302 only, to those addresses. DNS names,
ranges, broadcast and multicast relay traffic are rejected. Nonempty
configuration disables Home Proxy forwarding and WAN relay, even if
`CHIAKI_RELAY_ALLOW_WAN=true`.

Empty or unset configuration keeps the original upstream behaviour,
including its broader private-network relay permissions. This feature is
specific to this packaging repository; existing images need rebuilding.
See [policy and validation details](docs/direct-lan.md) and
[private Komodo deployment guidance](docs/komodo.md).

## Reverse Proxy

The container provides HTTP and WebSocket services on TCP
port 8080.

For remote access, use an HTTPS reverse proxy such as:

- Traefik
- Nginx
- Caddy
- Nginx Proxy Manager

The default Compose configuration publishes the HTTP port
on localhost only. For a containerised reverse proxy, attach
both containers to a shared Docker network instead.

Ensure the reverse proxy:

- Supports WebSocket connections and upgrades.
- Uses a trusted TLS certificate.
- Preserves the application's cross-origin isolation headers.
- Does not cache or buffer WebSocket traffic.
- Uses timeouts suitable for long-lived streaming sessions.

Chiaki-NG Web supplies the following headers:

```text
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
Cross-Origin-Resource-Policy: same-origin
```

These headers support the application's WebAssembly
threading and SharedArrayBuffer requirements.

Set `CHIAKI_PUBLIC_ORIGIN` to the external HTTPS URL.

## Network Requirements

The container must be able to communicate with your console.

| Port | Protocol | Purpose |
| --- | --- | --- |
| 9295 | TCP and UDP | Registration search and Remote Play session |
| 9296–9297 | UDP | Remote Play media |
| 987 | UDP | PS4 discovery |
| 9302 | UDP | PS5 discovery |

Automatic console discovery may not work across Docker
bridge networks or routed VLANs. In this case, add your
console manually using its IPv4 address. With this build, configure
`CHIAKI_DIRECT_LAN_HOSTS` first to enable direct registration. Broadcast
discovery is deliberately blocked in direct LAN mode; unicast discovery
and wakeup packets are permitted to listed consoles only.

These console-side ports do not normally need to be
forwarded from the Internet when the container can
communicate directly with the console.

The upstream WebAssembly implementation does not support
PSN hole punching.

## Persistent Data

Application data is stored in `/data` inside the container.

The provided Compose configuration uses a persistent
Docker volume named `chiaki-data`.

This contains the SQLite database, registered consoles
and user configuration.

Back up this volume regularly and protect its contents,
as it may contain sensitive console registration data.

## Updating

After reviewing the desired image version, update using:

```bash
docker compose pull
docker compose up -d
```

Persistent application data is retained during container
replacement.

## Building from Source

To build the Docker image locally:

```bash
docker build --progress=plain -t chiaki-ng-web:local .
```

The multi-stage Dockerfile compiles the upstream application
using Emscripten and packages the resulting WebAssembly
application with a Node.js runtime.

It applies `patches/0001-direct-lan-allowlist.patch` before the build,
including the UI copied by CMake. The patch is reviewed against upstream
`70669b47a16376768001db229e3e8c3baf3e5238`; another revision fails the build
until the revision check and patch have been reviewed together.

To run the policy, proxy runtime and registration-form checks with Node.js
22 or 24 (without building WebAssembly):

```bash
git clone https://github.com/CSystem77/Chiaki-NG-Web.git ../chiaki-upstream
git -C ../chiaki-upstream checkout --detach 70669b47a16376768001db229e3e8c3baf3e5238
node scripts/test.mjs --source ../chiaki-upstream --apply
```

Apply once to a clean checkout. Omit `--apply` for subsequent test runs.
Pull requests run these tests plus the image build, native container
TCP/UDP checks, WebAssembly validation and source-archive checks. Publication
remains restricted to successful runs on `main`.

## Project Status

This is an independent packaging project.

Direct LAN registration and streaming support is implemented by the
packaging patch. Automated tests use console transport fixtures; successful
pairing with a physical console and sustained gameplay still require
deployment validation. See [the validation boundaries](docs/direct-lan.md#validation).

## Upstream Projects

All credit for the Remote Play implementation belongs
to the original developers and upstream contributors.

- [Chiaki-NG Web](https://github.com/CSystem77/Chiaki-NG-Web)
- [Chiaki-ng](https://github.com/streetpea/chiaki-ng)
- [Original Chiaki](https://github.com/thestr4ng3r/chiaki)

Please report Docker packaging issues to this repository
and application-specific issues to the appropriate upstream
project.

## Corresponding Source

Each published container image includes a compressed archive
of the corresponding application source, upstream dependencies,
build-time modifications and Docker packaging instructions.

The archive is located at:

`/usr/share/chiaki/source.tar.gz`

To retrieve it without starting the application:

```bash
docker pull ghcr.io/voidnet-stack/chiaki-ng-web-docker:latest

docker create --name chiaki-source \
  ghcr.io/voidnet-stack/chiaki-ng-web-docker:latest

docker cp chiaki-source:/usr/share/chiaki/source.tar.gz .

docker rm chiaki-source
```

The archive also includes `packaging/UPSTREAM_REVISION`,
which identifies the upstream commit used for compilation.

`app/` contains the patched application and build output. `packaging/`
also includes the patch, tests, documentation, Compose example and CI
workflow. Extract the archive and build from `packaging/` to reproduce the
Docker recipe (network access is needed for base images and dependencies).
The archived `app/` tree includes the checked-out upstream submodules and
the source as modified by the build. It can also be built with the archived
`app/scripts/build-wasm.sh` in an Emscripten environment.

The same source retrieval method applies to commit-specific
container image tags.

## Licence

This project is licensed under the GNU Affero General
Public License v3.0.

See [LICENSE](LICENSE) and [NOTICE.md](NOTICE.md) for
licensing and attribution information.

Original upstream copyright notices and applicable
third-party licences remain in effect.

## Disclaimer

This project is not affiliated with, endorsed by or
certified by Sony Interactive Entertainment or the
upstream Chiaki developers.
