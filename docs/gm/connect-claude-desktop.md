---
title: Connect Claude Desktop to the server
description: Install the small Windows client so Claude Desktop on your PC reaches the Foundry AI Tool that runs on the home server, with a key that only you hold.
---

# Connect Claude Desktop to the server

Foundry and the tool run on the home server, not on your PC. To let Claude Desktop on your PC talk
to them, you install a small program once. It does two things: it adds the five Foundry connectors
to Claude Desktop, and it keeps a private, locked tunnel open to the server. You do this once, and
you need your **tunnel key** (two pieces of text) from the person who built the tool.

There is a second way with no installer and no tunnel key: add the connectors to Claude by their web
address and an email sign-in. See [Connect Claude by web address](connect-claude-web.md). It needs a
paid plan (Pro or Max), because a free plan allows only one custom connector; the installer works on Free.

You need: a Windows PC, Claude Desktop installed and signed in, and the tunnel key. About 10 minutes.
The free Claude plan is enough to connect, but it has a limit per five hours and one per week; see
[Claude Free or Pro](claude-plans.md).

This is one of the [one-time setups](README.md#one-time-setups). For a new install do "Install",
"Check that it works" and "Stop the Allow questions", in that order. To move to a newer client
(a file called `FoundryMCPServer-Setup-vX.Y.Z.exe`) do "Update the client".

## Install

1. **Quit Claude Desktop completely.** Right-click its icon in the tray (bottom right, near the
   clock) and choose **Quit**. Closing the window is not enough. The installer will not close it for
   you.
2. Download `FoundryMCPServer-Setup-vX.Y.Z.exe` (X.Y.Z is the newest version number) from **Assets** at the bottom of
   the newest release on <https://github.com/Gnuminator/Foundry-VTT-MCP-Ai-Tool/releases>, or use
   the copy you were sent. Run it.
3. On the page called "Bridge address", tick **Use the Cloudflare tunnel**. In **Tunnel name**
   type the name you were given (it starts with `mcp.`). Leave the address and the port as they are.
4. Go on. A small window asks for the **Client ID**, then the **secret**. Paste each one and press
   Enter. The secret is hidden while you type; that is normal. Nothing you paste is shown or saved
   anywhere except in a locked store that only your Windows user can open.
5. Finish. Start Claude Desktop. Click the **+** in the chat box, choose **Plugins**, and switch
   on the ones you want (`foundry-mcp` is Core; for a game night switch on Core, Play and Prep, see
   [Asking Claude](asking-claude.md#tool-sets-which-switches-to-turn-on)).
   A connector that is switched off is not available in that chat. Then do "Stop the Allow
   questions" below once, so Claude does not ask "Allow?" on every tool call.

## Update the client

The client does not update itself unless the person who built the tool switches that on for your PC
(see "Automatic updates" below). When the person who built the tool sends a new
`FoundryMCPServer-Setup-vX.Y.Z.exe`, install it over the old one: the same steps as "Install" above.
The address page is already filled in. The installer tells you a key is already stored: press
Enter at the Client ID to keep it, and you do not paste anything. Only paste a new Client ID and
secret if you were given new ones.

Do this when Claude seems to be missing tools that the guides mention. An old client hides newer
tools without any error. To check: make sure the Prep connector is switched on (the **+** menu, then **Plugins**), then in a new
chat ask Claude _"Run get-preflight"_. The row **Claude Desktop connectors are up to date** is green
when you are current. A warning means an old client is still connected: quit Claude Desktop from the
tray, run the newest installer, start Claude Desktop again and ask once more. If the row says no
connector is connected, Claude Desktop is not connected to the server yet; that is not an update
problem.

### Automatic updates (off until switched on)

With the Cloudflare tunnel the client can update itself, but only after it is switched on for your
PC. Once on, it asks the table which version it runs when you sign in to Windows and again about
every hour while you stay signed in. If your client is older, it downloads that exact release from GitHub, checks it against the release's
`SHA256SUMS.txt`, and installs it silently with your key kept. If Claude Desktop is open, it waits
in the background and installs when you quit it from the tray (closing the window is not enough);
give it about half a minute before you start Claude Desktop again. If the download or the check
fails, nothing is installed; if the installer itself fails, it puts the old files back. After a
failed check or installer, that version is left alone for 12 hours ("Update the client now" tries
at once); a failed download is tried again the next hour. The result is one line in `%LOCALAPPDATA%\FoundryMCPServer\tunnel\update.log`; restart
Claude Desktop afterwards to load the new client. The "update available" notice on the dashboard
goes away once your client matches the table.

Switch it on or off with (PowerShell):

```powershell
& "$env:LOCALAPPDATA\FoundryMCPServer\client-update.ps1" -Action Enable
& "$env:LOCALAPPDATA\FoundryMCPServer\client-update.ps1" -Action Disable
& "$env:LOCALAPPDATA\FoundryMCPServer\client-update.ps1" -Action Status
```

**Without the tunnel** (a direct connection over Tailscale) the installer sets the same thing up on
its own and switches it **on** the first time. It reads the table's version from the address you
gave the installer, checking at the same times, and its task is called "Foundry AI Tool client update". Its files are in
`%LOCALAPPDATA%\FoundryMCPServer\update`. To update at once, quit Claude Desktop from the tray and open "Update the client now"
from the Start menu (folder "Foundry AI Tool Client"); every install has it, and it runs even if
automatic updates are off.
Switch automatic updates on or off with:

```powershell
& "$env:LOCALAPPDATA\FoundryMCPServer\client-update.ps1" -Action Disable -StateDir "$env:LOCALAPPDATA\FoundryMCPServer\update"
& "$env:LOCALAPPDATA\FoundryMCPServer\client-update.ps1" -Action Enable -StateDir "$env:LOCALAPPDATA\FoundryMCPServer\update"
```

A silent install with `/NOAUTOUPDATE` leaves it off.

This does not touch the Obsidian plugin. The server writes the newest plugin into the GM vault and
Syncthing brings it to your PC (see the [Obsidian sync guide](setup-obsidian-sync.md)); restart
Obsidian to load it.

## Check that it works

Done when it looks like this: ask Claude _"What world is open in Foundry?"_ A normal answer with
the world's name means you are connected. Then make sure the Prep connector is switched on and ask
_"Run get-preflight"_: the row **Claude Desktop connectors are up to date** is green. If Claude says
it cannot reach the bridge, go to the list below.

## Stop the "Allow" questions

Without this step Claude Desktop asks "Allow?" on almost every Foundry tool call, in every new chat.
Claude Desktop keeps this choice in your account, not in a file, so the installer cannot set it for
you. You do it once per connector.

1. In Claude Desktop open **Settings**, then **Plugins**, and pick the **Connectors** filter.
2. Click one of the Foundry connectors (`foundry-mcp`, `foundry-mcp-play`, `foundry-mcp-prep`,
   `foundry-mcp-build`, `foundry-mcp-admin`).
3. Under **Tool permissions**, click the drop-down on the right of the **Read-only tools** line
   (it may say **Blocked** or **Needs approval** now) and choose **Always allow** (the check mark).
4. Do the same on the **Write/delete tools** line. We suggest **Always allow** there too, because
   the tool already shows you a plan and asks you to confirm before it changes anything, so you
   see one question, not two. Do not leave either line on **Blocked**: then Claude cannot use
   those tools at all.
5. Repeat for the other connectors you use. At the table that is `foundry-mcp` (Core),
   `foundry-mcp-play` and `foundry-mcp-prep`; do `foundry-mcp-build` and `foundry-mcp-admin` too if
   you switch them on.

On a new install every Foundry connector may show **Blocked** for both groups. Set each connector
you use; a connector you never set stays as it is.

Each Foundry tool is marked as reading or changing, so the two groups sort themselves. A few Play
tools act at once without a plan (rolls, chat messages, moving or deleting tokens); with **Always
allow** on writes, Claude Desktop will not stop for those either. Details in
[Asking Claude](asking-claude.md).

**To go back:** on the connector's **Tool permissions** screen, set the **Write/delete tools**
drop-down to **Needs approval** (the hand). Do the same for **Read-only tools** if you want to be
asked for reading too.

## If something does not work

- **"The bridge is not reachable":** the tunnel may be stopped. Open PowerShell and run the status
  line the person who built the tool gave you, or restart your PC. The tunnel starts by itself at
  every sign-in.
- **The five connectors are missing:** Claude Desktop was still running and rewrote its settings
  when it quit. Quit it from the tray and run the installer again.
- **The key was refused:** the Client ID or the secret was pasted wrong, or the key was switched
  off. Run the installer again and paste both again, or ask for a new key.
- **Everything worked yesterday and nothing works today:** open the game's address first.
  If it does not load, the server is down; see the [Game night runbook](game-night-runbook.md).

## Taking it off

Settings, Apps, **Foundry AI Tool Client**, Uninstall. It removes the five connectors, the tunnel
and your stored key. Your key can also be switched off from the server side at any time, so a lost
laptop is not a problem: tell the person who built the tool.

## Good to know

- The tunnel carries only the connection between Claude Desktop and the tool. Nobody on the internet
  can use it without the key, and the key never leaves your PC.
- You do not need Tailscale or any other program for this.
- If you move to a new PC, install again there with the same key, or ask for a fresh one and have
  the old one switched off.
