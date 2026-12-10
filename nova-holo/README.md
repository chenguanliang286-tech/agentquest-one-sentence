# NOVA 星闪卡坊 · 全息拆包台

一个纯静态的网页抽卡页：撕开卡包、翻牌、收集 12 张全息卡。不依赖任何框架，也不需要 `npm install`。

## 本地运行

```bash
node server.mjs        # 需要 Node.js 18+，默认端口 4180
# 或
python3 -m http.server 4180
```

然后打开 http://127.0.0.1:4180 。

## 迁移到其他网站

所有资源都用相对路径。把 `index.html`、`src/`、`assets/` 三项复制到任意静态站点的子目录即可，
例如 `https://你的网站/games/nova/`（访问时网址末尾保留 `/`）。

- 卡池、概率、卡包文字：`src/cards-config.js`
- 品牌字标和舞台背景：`assets/brand/`（NOVA 自有素材）
- 页面标题：`index.html`

## 来源与许可

基于 [Lone3m-tech/prism-holo-pack](https://github.com/Lone3m-tech/prism-holo-pack)（MIT License，© 2026 SimpleMkt）改造。
按原项目的品牌声明，原 SimpleMkt 字标和舞台背景已替换为 NOVA 自有素材。原 MIT 许可证全文见 `LICENSE`。
