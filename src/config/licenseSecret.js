// 授权码签名密钥(HMAC-SHA256)
// 浏览器端必须能拿到这个密钥才能签发 / 校验授权码,
// 因此这个值无论如何都会进前端 bundle——几十人规模接受这个风险。
// 想减少泄漏只能上 wasm 混淆或后端校验,这里不做。
//
// 优先级:
//   1. process.env.REACT_APP_LICENSE_SECRET  ← 推荐(每个环境单独配)
//   2. DEFAULT_SECRET                        ← 仅 dev 用,部署到生产前请改掉

const ENV_SECRET =
  typeof process !== "undefined" && process.env && process.env.REACT_APP_LICENSE_SECRET;

export const LICENSE_SECRET =
  ENV_SECRET && ENV_SECRET.length >= 8
    ? ENV_SECRET
    : "dev-only-secret-replace-me-before-deploy";
