### Development

- **Cloudflare guard in modes that do not ask:** the Claude Code hook now denies a Cloudflare write
  in bypass permissions and the other modes where an approval prompt would be answered without the
  user. Reads still run in every mode.
