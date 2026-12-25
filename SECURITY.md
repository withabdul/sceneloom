# Security

A scene is a program. Its scripts run with your permissions and can read files and use the network. Sceneloom is **not a sandbox**. Render only projects you trust, or run it in a container or virtual machine.

`sceneloom preview` listens only on `127.0.0.1`.

Scenes that use WebGL or WebGPU start an `npm install` of a fixed version of `gl` or `webgpu` in `~/.sceneloom/packages`.

## Report a problem

Use "Report a vulnerability" in the Security tab of the GitHub repository. Please do not open a public issue. Only the latest version gets fixes.
