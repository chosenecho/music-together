# 一起音乐维护入口

[产品需求](PRD.md) · [架构与数据边界](architecture.md) · [界面](ui-design.md) · [测试](testing.md) · [覆盖范围](coverage.md) · [版本记录](../CHANGELOG.md)

使用 Node.js 24。安装入口为 package.json 指向的宿主服务和预构建 bundle.js。发布前检查回归基线、安装包内容、图标和版本，交由独立审查人复核。仅经授权发布同一提交的标签、安装包和 SHA256SUMS.txt。
