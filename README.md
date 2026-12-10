# Dev Studio

Dev Studio is a local-first workstation dashboard for Apple-silicon Macs.

## Run locally

Install Node.js and Git, then run `npm ci` and `npm start` from the workspace root. Run `npm test` to exercise Git workflows against disposable repositories and check shell edits, nvm arguments, and release feeds. The shell tests require zsh.

`npm run package:mac` builds an ARM64 app bundle in `dist/Dev Studio-darwin-arm64`. On macOS this command ad hoc signs and verifies the local development build using the system codesign tool. It uses no Apple developer account or certificate. A cross-build from Linux skips this signing step.

## Desktop features

- Discover existing clones under `~/Projects`. Paste a GitLab SSH or HTTPS clone URL to create a clone under its full namespace and project name. Dev Studio uses the existing Git credential configuration.
- Review branch status, working tree changes, and incoming commits. Select one or more repositories for fetch or pull, or leave the selection empty to operate on all. Pull fast-forwards clean tracking branches and reports which repositories were skipped.
- Enable **Watch** for repos to fetch every three minutes while Dev Studio runs. The macOS menu bar keeps checks available after the window closes. Notifications respect macOS notification settings.
- Inspect the tools detected through your login shell and the desktop apps indexed by macOS.

- Manage installed Node versions, aliases, and the default version through the nvm loaded by your zsh login shell.
- Preview changes to Oh My Zsh theme, plugins, and simple history settings. Use the proposed file editor for custom configuration. Dev Studio validates syntax, checks for external edits, and saves a backup beside the effective file before replacing it.
- Set an optional HTTPS release feed in **Updates**. The app checks it on launch and every six hours and shows a notice when a newer stable release is available. Downloads open in the browser.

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
