# Dev Studio

Dev Studio is a local-first workstation dashboard for Apple-silicon Macs.

## Run locally

Install Node.js and Git, then run `npm ci` and `npm start` from the workspace root. Run `npm test` to exercise the Git workflows against disposable local repositories.

`npm run package:mac` builds an ARM64 app bundle in `dist/Dev Studio-darwin-arm64`. This is a local development build. macOS may apply Gatekeeper restrictions to a copy downloaded from elsewhere.

## First milestone

- Discover existing clones under `~/Projects`. Paste a GitLab SSH or HTTPS clone URL to create a clone under its full namespace and project name. Dev Studio uses the existing Git credential configuration.
- Review branch status, working tree changes, and incoming commits. Select one or more repositories for fetch or pull, or leave the selection empty to operate on all. Pull fast-forwards clean tracking branches and reports which repositories were skipped.
- Enable **Watch** for repos to fetch every three minutes while Dev Studio runs. The macOS menu bar keeps checks available after the window closes. Notifications respect macOS notification settings.
- Inspect the tools detected through your login shell and the desktop apps indexed by macOS.

## Roadmap

Complete v1 with nvm version and alias management, previewable and backed-up Oh My Zsh settings edits, and release update notices. Verify Git credential handling, notifications, and packaging on Apple silicon.

After v1, add repo-scoped terminal sessions and explore Claude Code and Codex integration. Evaluate copying or adapting selected MIT-licensed T3 Code features for sessions, worktrees, progress, and diff review. Preserve upstream license and copyright notices for copied code. Keep the PWA deferred.
