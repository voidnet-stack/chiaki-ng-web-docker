# Private Komodo rollout after review

These are deployment instructions, not an instruction to change a running
stack now. First review the packaging patch and obtain passing CI results.
The new variable has no effect in an older image that lacks this patch.

## Prepare the private Compose change

Keep private hostnames, credentials and stack files in your private
deployment repository. Preserve the existing Traefik labels, networks,
authentication settings, database volume and other environment values.

In your existing Chiaki Compose file, add this under the service's existing
`environment` mapping:

```yaml
      CHIAKI_DIRECT_LAN_HOSTS: ${CHIAKI_DIRECT_LAN_HOSTS:-}
```

In Komodo's stack environment, set the actual console IP, for example:

```dotenv
CHIAKI_DIRECT_LAN_HOSTS=192.168.1.50
```

Komodo writing a variable into `.env` alone does not pass it to the
container: the Compose environment mapping above is required. Set a
reviewed image tag such as `ghcr.io/voidnet-stack/chiaki-ng-web-docker:sha-<reviewed-commit>`
or pin its digest after it is published. Record the current image digest
for rollback. Avoid an unreviewed `latest` update during this change.

The existing configuration may retain `CHIAKI_RELAY_ALLOW_WAN=false`.
An enabled allowlist overrides even `true`. Home Proxy users must use a
separate instance or remain on upstream mode.

## Before redeployment

1. Back up the existing `chiaki-data` volume while the application is
   stopped, or use an SQLite-consistent backup method. Record the current
   Compose configuration and image digest. Do not remove the volume.
2. Review the private repository diff. In Komodo retain run directory
   `stacks/chiaki` and the existing filename. For `compose.yaml`, an empty
   file-path list uses that default; for `compose.yml`, specify it explicitly.
3. Validate the Compose configuration with its required environment values
   available. Pull the reviewed image only after publication is approved.
4. Redeploy the Chiaki service after review. Other services need no change.

## Verify the deployment

Check the startup logs for:

```text
Direct LAN allowlist: 1 console(s); Home Proxy and WAN relay disabled
```

If configuration is invalid, startup must fail with a
`CHIAKI_DIRECT_LAN_HOSTS` error rather than falling back to unrestricted
mode. Confirm the environment value is present in the container:

```bash
docker exec chiaki node -p 'process.env.CHIAKI_DIRECT_LAN_HOSTS'
```

With the console on and Remote Play enabled, sign in through the existing
HTTPS URL. In the console form, enter its exact IP manually and run the
port test. On success, obtain a fresh eight-digit Link Device PIN from
the console and complete registration with the existing PSN account ID.
Then verify video, audio, controller input, a sustained session and, if
needed, rest-mode wakeup. A link PIN or account credential does not belong
in the public packaging repository.

TCP 9295 reachability does not prove UDP registration/media connectivity.
If pairing or streaming fails, collect application logs and identify the
failing protocol first. Do not add WAN forwarding or change firewall
rules solely because the old application requested a Home Proxy. No
firewall change is part of this rollout.

## Rollback

Restore the recorded image digest and previous private configuration,
then redeploy the same service using the same persistent volume. This
patch introduces no database schema change. Removing the allowlist while
keeping the patched image restores upstream behaviour, including broader
private-network relay permissions; it is not a restrictive fallback.
