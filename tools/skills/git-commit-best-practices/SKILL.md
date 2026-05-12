# Git Commit Best Practices

写 commit message 和 PR 描述时遵循。

## 单一职责
一个 commit 只做一件事。同一个 commit 不要混业务改动 + 无关的格式化、依赖升级。混了的话拆开。

## Message 结构（subject + body）
```
<scope/type>: <短句陈述事实，命令式现在时>

<空行>

<可选 body：解释 WHY，1-3 段；段间空行>
<可选 footer：BREAKING CHANGE / 关联 issue / co-author>
```

### Subject
- 70 字符以内
- 命令式：「add X」「fix Y」不写「added/fixed」
- 不要句号
- 表达**做了什么** + 范围；不堆砌"refactored some code in foo"

### Body（必要时）
- 解释 **WHY**：为什么这个改动是对的？背景是什么？尝试过什么？
- 不必复述 diff——diff 自己会说
- 标注 trade-off：为什么这样做不是另一种做法
- 标注假设：依赖了什么前置条件

## 反模式（不要写）
- ❌ "wip"、"misc fixes"、"update"——不可读，等于没写
- ❌ "fix bug"——哪个 bug？怎么修的？
- ❌ Subject 抄了文件名："modify user.service.ts"
- ❌ 把整段日志/输出粘到 body
- ❌ 多语言混杂（中英文掺着）——同一仓内保持风格一致

## PR 描述模板
```
## Summary
<1-3 bullet 总结改动>

## Motivation / Context
<为什么做这个改动；解决了什么>

## Approach
<关键设计决策；有没有考虑过别的做法>

## Test plan
- [ ] <具体测试步骤>

## Breaking changes / migrations
<如果有；如果没有写"None">
```

## 自检
- [ ] subject 单独看懂吗？
- [ ] body 解释了 WHY，不只 WHAT？
- [ ] 一个 commit 一件事？
- [ ] 没引入无关改动（debug 日志、TODO、commented-out 代码）？
