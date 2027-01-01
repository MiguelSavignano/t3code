**T3-simple-mods · Linux x86_64 · unofficial fork.** AWS profile controls and Skills/MCP history in the composer. Independent of T3 Tools, Inc.

### Already using a stable T3-simple-mods AppImage?

Keep the **Stable** update channel selected. Accept the update in the app and restart when prompted. The AppImage and its folder must be writable by your user. If updates are disabled by policy, use the manual steps below.

### First install or upgrading from T3 AWS, a preview, or a .deb?

**One manual installation is required.** Close all T3 windows first. This build shares the existing local profile. Keep `~/.t3` and `~/.config/t3code-v2` and back them up before switching. Separate AWS profiles from older custom launchers are not imported automatically. An older .deb is a separate installation and will not be replaced.

Download **T3-simple-mods-x64.AppImage**, **icon.png**, **latest-linux.yml** and **SHA256SUMS** into the same folder. Open a terminal there and run the following block. It creates a menu shortcut for your account.

```bash
(
  set -e
  sha256sum -c SHA256SUMS
  app="$HOME/Applications/T3-simple-mods-x64.AppImage"
  mkdir -p "$HOME/Applications" "$HOME/.local/share/applications"
  install -m755 T3-simple-mods-x64.AppImage "$app"
  install -m644 icon.png "$HOME/Applications/T3-simple-mods.png"
  cat > "$HOME/.local/share/applications/t3-simple-mods.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=T3-simple-mods
Exec="$app" %U
Icon=$HOME/Applications/T3-simple-mods.png
Terminal=false
Categories=Development;
StartupWMClass=com.t3tools.T3Code
DESKTOP
)
```

Open **T3-simple-mods** from the applications menu. Replace any old pinned shortcut. The updater reads the YAML directly from GitHub after installation. No token, root access or background script is needed.
