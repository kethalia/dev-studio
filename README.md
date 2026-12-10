# Dev Studio

Dev Studio is a local-first workstation dashboard for Apple-silicon Macs.

## Run locally

Install Node.js and Git, then run `npm ci` and `npm start` from the workspace root. Run `npm test` to exercise Git workflows against disposable repositories and check shell edits, nvm arguments, and release feeds. The shell tests require zsh.

`npm run package:mac` builds an ARM64 app bundle in `dist/Dev Studio-darwin-arm64`. On macOS this command ad hoc signs and verifies the local development build using the system codesign tool. It uses no Apple developer account or certificate. A cross-build from Linux skips this signing step.

## Desktop features

- **Projects** groups GitLab projects by what needs attention. Add a project from its GitLab clone link, check for changes, or download updates for one or more projects. New clones use the GitLab namespace under \`~/Projects\`. Downloads fast-forward clean tracking branches and report why other projects were skipped.
- Turn on **Notify me** for individual projects. Dev Studio checks them every three minutes while it runs, including from the macOS menu bar.
- **Tools** shows locally installed tools and update availability. **Apps** covers VS Code and iTerm2. The version picker shows Homebrew upgrades and version-specific publisher releases when available.
- **Node.js** lists published Apple-silicon releases by major, minor, and patch. Install versions through nvm and choose the default for new terminals. Version shortcuts are under the advanced controls.
- **Terminal setup** previews Oh My Zsh themes and offers a multi-select for plugins with links to their documentation. Use the advanced file preview for custom config. Dev Studio validates syntax, checks for external edits, and creates a backup before saving.
- **Updates** brings together remote project changes, tracked tool and app releases, and the optional Dev Studio release feed. Software checks run shortly after startup and then every six hours. New software updates generate macOS notifications when the OS permits them.

## Changing versions

Dev Studio can install specific Node releases through nvm. It can also change versions for npm-managed tools and a clean nvm checkout from the official Git repository. It can upgrade recognized Homebrew formulas and casks. Older Homebrew releases, bundled tools, and installations from another installer use the publisher’s release or download page. Dev Studio leaves the final installation to that installer. Update checks cover the tools listed in Dev Studio.

## Release feed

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
