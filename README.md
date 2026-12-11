# Dev Studio

Dev Studio is a local-first workstation dashboard for Apple-silicon Macs.

## Run locally

Install Node.js and Git, then run `npm ci` and `npm start` from the workspace root. Run `npm test` to exercise Git workflows against disposable repositories and check shell edits, nvm arguments, and release feeds. The shell tests require zsh.

`npm run package:mac` builds an ARM64 app bundle in `dist/Dev Studio-darwin-arm64`. On macOS this command ad hoc signs and verifies the local development build using the system codesign tool. It uses no Apple developer account or certificate. A cross-build from Linux skips this signing step.

## Desktop features

- **Projects** groups local Git repositories by what needs attention. Add a project from its GitLab clone link, check for changes, or download updates for one or more projects. Use **Settings → Project folders** to scan multiple folders and choose the default for new clones. Dev Studio starts with `~/Projects`. New clones preserve the GitLab namespace inside the folder selected in the clone dialog. Downloads fast-forward clean tracking branches and report why other projects were skipped. Local status checks run once a minute while the app window is visible. Change the interval in **Settings → Project folders → Local status checks**.
- **Project storage** measures allocated space per checkout and shows the free space on the default clone drive. The GitHub tab lists repositories available to your signed-in GitHub CLI account. Install `gh` and run `gh auth login --hostname github.com` to connect. The GitLab tab uses the default host and Git protocol from your existing `glab` login. Its catalog includes projects you’re a member of. The projected total uses both providers’ reported sizes for repositories you haven’t cloned. GitLab projects without accessible size statistics are marked unavailable. Working files and local build artifacts can make clones larger.
- Turn on **Notify me** for individual projects. Dev Studio checks them every three minutes while it runs, including from the macOS menu bar.
- **Tools** shows locally installed tools and update availability. **Apps** covers VS Code and iTerm2. The version picker shows Homebrew upgrades and version-specific publisher releases when available.
- **Software actions** let you manage versions, apply available updates, and confirm removal for installations with a supported remover. App bundles installed outside Homebrew move to Trash.
- **Node.js** lists published Apple-silicon releases by major, minor, and patch. Install versions through nvm and choose the default for new terminals. Version shortcuts are under the advanced controls.
- **Terminal setup** previews Oh My Zsh themes and offers a multi-select for plugins with links to their documentation. Use the advanced file preview for custom config. Dev Studio validates syntax, checks for external edits, and saves the previous file in **Terminal setup → Configuration history**. Restoring a version saves a copy of the current file. Tool commands share a cached shell environment, which refreshes after Dev Studio changes your shell settings or nvm versions.
- **Updates** brings together remote project changes, tracked tool and app releases, and the optional Dev Studio release feed. Software checks run shortly after startup and then every six hours. New software updates generate macOS notifications when the OS permits them.

## Appearance

Open **Settings → Appearance** to select a theme and a color palette. The theme can follow macOS or be set to Light or Dark. All six palettes work with either theme, and Dev Studio remembers the two choices independently.

## Changing versions

Open **Manage version** in Tools or Apps and select a published release. Dev Studio selects the installer from the detected setup:

- Node.js uses nvm when installed through nvm. npm-managed tools use npm. Corepack-managed Yarn changes its default release and still respects versions pinned by individual projects.
- Homebrew tools can upgrade directly or install an exact historical formula into a local versions tap. Dev Studio keeps the previous keg and checks which version a new terminal actually runs. Older formulas can require compilation, depend on Homebrew history, or be unavailable on current macOS.
- Standard standalone nvm and Bun installations are changed in place. Bun requires an Apple-silicon release archive with a publisher checksum.
- VS Code and iTerm2 use the publishers’ macOS archives. The app checks the selected version, Apple-silicon support, and publisher signature before installation. Quit the target app before making the change. Dev Studio saves the previous bundle beside the install in a hidden backup folder. Homebrew’s cask receipt and each app’s automatic update preferences keep their existing settings.

System binaries remain managed by macOS. A Homebrew alternative can take effect in your terminal if its path has priority. Custom installers and unwritable app directories can require manual changes.

## Oh My Zsh catalog

Terminal setup uses the bundled theme and plugin catalog from the [official Oh My Zsh repository](https://github.com/ohmyzsh/ohmyzsh/tree/8e3f188f0163b652e8c899bc47aae5ba66cfce45) and the official [themes](https://github.com/ohmyzsh/ohmyzsh/wiki/Themes) and [plugins](https://github.com/ohmyzsh/ohmyzsh/wiki/Plugins) wiki pages. Theme screenshots load from the official gallery when available. Your font, color scheme, and terminal settings can change how a prompt appears.

## Published builds

GitHub Actions runs the tests and publishes an Apple-silicon build after each change lands on `main`. The [latest release](https://github.com/kethalia/dev-studio/releases/latest) includes the ZIP and its SHA-256 checksum. Builds use local ad hoc signing. Downloaded copies can still encounter Gatekeeper because they are not notarized.

Each release is tagged with a stable version. The version in `package.json` is the minimum for the next release. When the latest tag is already at or above that minimum, the workflow increments its patch version. Reruns reuse the tag for the same commit.

To enable update checks in Dev Studio, paste the [GitHub release feed URL](https://github.com/kethalia/dev-studio/releases/latest/download/release.json) into **Updates → Dev Studio release feed**.

## Custom release feed

Serve a JSON file such as the following on an HTTPS URL that returns it directly. The feed is optional and has no default server.

```json
{
  "version": "0.3.0",
  "downloadUrl": "https://example.com/releases/Dev-Studio-arm64.zip"
}
```

## Roadmap

Verify Git credential handling, notifications, and first launch on Apple silicon.

After v1, add repo-scoped terminal sessions and explore Claude Code and Codex integration. Evaluate copying or adapting selected MIT-licensed T3 Code features for sessions, worktrees, progress, and diff review. Preserve upstream license and copyright notices for copied code. Keep the PWA deferred.

## Interface components

Dev Studio uses [Base UI](https://base-ui.com/) components with React throughout the desktop interface. The compact navigation, button styles, and searchable version picker take inspiration from the [T3 Code component library](https://github.com/pingdotgg/t3code/tree/main/apps/web/src/components/ui). Running or packaging the desktop app builds the renderer bundle automatically.

The interface uses [Lucide](https://lucide.dev/) React icons. The macOS menu bar uses PNGs rasterized from the official Lucide SVG. Run the following to refresh that SVG from the pinned package.

```bash
npm run sync:icons
```

Add the `-- --tray` option to also refresh the menu bar PNGs with Inkscape installed.
