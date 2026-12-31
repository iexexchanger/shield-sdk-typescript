# Install Shield

Sign in to GitHub with an account that can read [shield-sdk-typescript](https://github.com/iexexchanger/shield-sdk-typescript). Download the [compiled package](https://github.com/iexexchanger/shield-sdk-typescript/releases/download/v1.0.0/iexexchanger-shield-sdk-typescript-1.0.0.tgz) or use GitHub CLI from your application directory.

```sh
gh release download v1.0.0 --repo iexexchanger/shield-sdk-typescript --pattern '*.tgz'
npm install ./iexexchanger-shield-sdk-typescript-1.0.0.tgz
```

To build from the tagged source with Git over SSH, use the following command with npm lifecycle scripts enabled.

```sh
npm install 'git+ssh://git@github.com/iexexchanger/shield-sdk-typescript.git#v1.0.0'
```

[Connect your site](../README.md#connect)
