Foundry AI Tool Client
======================

This installer connects Claude Desktop on this PC to a Foundry AI Tool bridge that runs on
another machine (the home server). Foundry, the bridge and the Foundry module live on that
machine, so none of them is installed here. This PC gets:

  - node.exe, the Node.js runtime that runs the client
  - foundry-mcp-client\index.cjs, the MCP client Claude Desktop starts
  - configure-claude.ps1, which edits Claude Desktop's settings
  - with the Cloudflare tunnel option: cloudflared.exe and tunnel-client.ps1, which keep a locked
    tunnel to the server open (the key is stored for your Windows user only)

QUICK START
-----------
1. Quit Claude Desktop completely (right-click its tray icon, Quit). The installer will ask
   again if it is still running; it never closes Claude Desktop for you.
2. Run the installer and enter the bridge address: the name or IP address of the server on your
   private network (for example its Tailscale name). The port is 31414 unless you were told
   otherwise. Or use the Cloudflare tunnel (below) when you are not on that network.
   With the Cloudflare tunnel instead: tick "Reach the bridge through the Cloudflare tunnel", type
   the tunnel name you were given (mcp.<your domain>) and paste the Client ID and the secret when a
   window asks. There is nothing to connect on this PC: the tunnel starts by itself when you sign
   in to Windows.
3. Start Claude Desktop. Without the tunnel, make sure your private network (Tailscale) is
   connected. Then switch the connectors on in the + menu, then Plugins.

Claude Desktop gets five connectors, one per tool set: foundry-mcp (Core), foundry-mcp-play,
foundry-mcp-prep, foundry-mcp-build and foundry-mcp-admin. Each one only connects to the bridge
and never starts a bridge on this PC (MCP_NO_SPAWN=1).

SILENT INSTALL
--------------
  FoundryMCPServer-Setup-vX.Y.Z.exe /S /HOST=<name or IP> [/PORT=31414] [/D=<folder>]
  FoundryMCPServer-Setup-vX.Y.Z.exe /S /TUNNEL=<mcp.domain> /TUNNELTOKENFILE=<file> [/PORT=31414]

The token file holds the Client ID on line 1 and the secret on line 2. The installer deletes it once
the token is stored (encrypted, for your Windows user only). On an upgrade /TUNNEL alone reuses the stored token.

/HOST is required on a first silent install (a later one can reuse the address the installer
remembered). The installer waits up to two minutes for Claude Desktop to quit; if it is still
running, the Claude Desktop step is skipped and the exit code is 3. Exit code 2 means the address
was missing or invalid, and 1 means Claude Desktop could not be configured (see the log below).
Two codes mean nothing was changed, so run it again: 5 (another install or uninstall of this client
was running) and 6 (node.exe was in use).
The address is a host name or IP address; an IPv6 address goes in brackets. /D must be the last
parameter and the folder must not be in quotes.

CHANGING THE ADDRESS
--------------------
Run the installer again. It remembers the last address. The old entries are replaced, and every
other connector in Claude Desktop's settings is left alone. A backup of each settings file
(claude_desktop_config.json.backup-<date>) is made first.

The current Claude Desktop (Microsoft Store version) reads its settings from
%LOCALAPPDATA%\Claude-Data\claude_<package id>\claude_desktop_config.json; the installer writes
that file first and says so in its log. Older versions read %APPDATA%\Claude or
%LOCALAPPDATA%\Packages\Claude_...\LocalCache\Roaming\Claude; every one of those that exists is
written too. Entries the installer does not own (for example Cast) are never touched.

UNINSTALL
---------
Settings, Apps (or Start Menu, Foundry AI Tool Client, Uninstall). It removes only the five
Foundry AI Tool entries from Claude Desktop's settings and the files it installed.

TROUBLESHOOTING
---------------
- The log is %TEMP%\foundry-mcp-claude-config.log.
- "The bridge is not reachable" in Claude: check that Tailscale is connected and that the
  address is right (run the installer again to change it).
- With the tunnel: run "powershell -ExecutionPolicy Bypass -File tunnel-client.ps1 -Action Status"
  in the install folder; it checks the logon task, the stored key and the connection, and prints
  no secret. The log is %LOCALAPPDATA%\FoundryMCPServer\tunnel\tunnel.log.
- The connectors are missing after the install: Claude Desktop was probably still running and
  rewrote its settings when it closed. Quit it completely and run the installer again.

SUPPORT
-------
Documentation: https://github.com/Gnuminator/Foundry-VTT-MCP-Ai-Tool
Issues: https://github.com/Gnuminator/Foundry-VTT-MCP-Ai-Tool/issues
