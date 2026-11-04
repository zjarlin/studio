# Repository Launcher

The npm package only locates or clones the selected Studio repository and invokes
its stable `packages/common/cli/bin/code-studio.js` entrypoint. Templates, module paths,
frontend selection, validation and upgrade behavior belong to the checkout.

New checkouts require `--studio-repo <url>` or
`CODE_STUDIO_STUDIO_REPOSITORY_URL`; there is no default clone address. Package
repository metadata never selects the runtime source. Git handles HTTPS, SSH,
and other supported transports without provider-specific CLI behavior.

Initialization clones the remote default branch. Commands use the existing
checkout without fetching; `upgrade` is delegated to the repository explicitly.
Existing workspaces reuse the checkout's `origin` when no URL is supplied.
No npm version is used as a Studio Git tag or revision.
