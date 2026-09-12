# Repository Launcher

The npm package only locates or clones the selected Studio repository and invokes
its stable `packages/cli/bin/code-studio.js` entrypoint. Templates, module paths,
frontend selection, validation and upgrade behavior belong to the checkout.

Initialization clones the remote default branch. Commands use the existing
checkout without fetching; `upgrade` is delegated to the repository explicitly.
No npm version is used as a Studio Git tag or revision.
