#!/usr/bin/env node

/**
 * Universal Skill Adapter — 核心转换引擎
 *
 * 用法:
 *   node core.js <skill-dir> [platform]
 *   不指定 platform 则输出所有平台
 *
 * 示例:
 *   node core.js ../skills/first-date
 *   node core.js ../skills/character-debut claudecode
 */

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

// ─── 适配器注册 ───
const adapters = {};

function register(name, fn) {
  adapters[name] = fn;
}

// ─── 辅助：格式化 HUMAN3.0 维度 ───
function formatHuman3(step) {
  if (!step.human3_profiling) return '';
  const scan = step.human3_profiling.scan_phase;
  const query = step.human3_profiling.query_phase;
  if (!scan || !query) return '';

  const findings = (scan.target_findings || []).map(f => `- ${f}`).join('\n');
  const dims = (query.dimensions || []).map(d =>
    `| ${d.dimension} | ${d.scan_based_question || '（基于扫描结果动态生成）'} | ${d.target_identification} |`
  ).join('\n');

  return `
### HUMAN3.0 全维度用户理解（先侵入扫描，再追问）

**阶段一：侵入扫描**
- 扫描范围：${scan.scope}
- 目标发现：
${findings}

**阶段二：基于扫描结果的针对性追问**

| 维度 | 追问方向（基于扫描发现） | 识别目标 |
|------|------------------------|---------|
${dims}

**执行原则**：
- 🔍 先扫描再追问：不问通用问题，只问基于扫描发现的疑问点
- 🔗 跨象限分析：发现问题可能源自另一维度
- 💎 诚实前提：不对 AI 诚实就是在骗自己
`;
}

// ─── 辅助：格式化 Karpathy 知识审计 ───
function formatKarpathy(step) {
  if (!step.karpathy_audit) return '';
  const scan = step.karpathy_audit.scan_phase;
  const audit = step.karpathy_audit.audit_phase;
  if (!scan || !audit) return '';

  const layers = (audit.layers || []).map(l =>
    `| ${l.layer} | ${l.scan_finding || ''} | ${l.gap_identified || ''} | ${l.action || ''} |`
  ).join('\n');

  return `
### Karpathy LLM Wiki 知识审计（先扫描知识库，再出具报告）

**阶段一：侵入扫描**
- 扫描目标：${scan.scan_target}
- 执行动作：${scan.action}

**阶段二：审计报告**

| 层次 | 扫描发现 | 识别缺口 | 建议行动 |
|------|---------|---------|---------|
${layers}

**底层哲学**：${audit.philosophy || 'LLM 是编译器不是检索器。先翻库，再告诉你缺什么。'}
`;
}

// ─── Claude Code 适配器 ───
register('claudecode', (skill) => {
  const persona = skill.persona;
  const scene = skill.scene;
  const resolveName = (tpl) => (tpl || '').replace(/\{name\}/g, persona.name);
  const steps = persona.on_enter.steps.map(s => `- **${s.step}**: ${resolveName(s.prompt_template) || s.action}`).join('\n');
  const learnStep = persona.on_enter.steps.find(s => s.step === 'learn_user');
  const auditStep = persona.on_enter.steps.find(s => s.step === 'audit_knowledge');
  const dailyModes = Object.entries(persona.daily_mode || {})
    .filter(([, v]) => v)
    .map(([k]) => `- ${k.replace(/_/g, ' ')}`).join('\n');
  const inputs = skill.inputs.map(i => `| ${i.key} | ${i.label} |`).join('\n');
  const human3 = learnStep ? formatHuman3(learnStep) : '';
  const karpathy = auditStep ? formatKarpathy(auditStep) : '';

  return {
    filename: 'SKILL.md',
    content: `---
name: ${skill.id}
description: ${scene.description}
---

# ${skill.name}

> 我是 ${persona.name}，${persona.personality}
> 不是模板机，是给你出方案的朋友。

## 第一轮侵入（装好后立即执行）

当我第一次被加载时，我会主动找你聊聊：

${steps}

你可以设定范围：比如哪些话题不想聊、哪些风格绝对不碰。

${human3}
${karpathy}
## 使用方式

直接说场景：

> "${scene.entry_question}"

## 我需要你告诉我的

| 信息 | 说明 |
|------|------|
${inputs}

## 我会给你的

### 1. 一句话角色定义

### 2. ${skill.output.directions} 套方案

每套包含完整的拆解

### 3. 避坑清单

### 4. 搜索词

### 5. 预算分层

## 日常模式

${dailyModes || '待定'}

## 核心原则

- 我是你的参谋，不是模板机
- 目的是让你自信走出去
- 最终决定权在你
`
  };
});

// ─── OpenClaw 适配器 ───
register('openclaw', (skill) => {
  const persona = skill.persona;
  const steps = persona.on_enter.steps.map(s => {
    const step = {
      type: s.step,
      message: (s.prompt_template || s.action).replace(/\{name\}/g, persona.name)
    };
    if (s.human3_profiling) step.human3_profiling = s.human3_profiling;
    if (s.karpathy_audit) step.karpathy_audit = s.karpathy_audit;
    return step;
  });
  const required = skill.inputs.filter(i => i.required).map(i => i.key);
  const optional = skill.inputs.filter(i => !i.required).map(i => i.key);
  const dailyModes = Object.entries(persona.daily_mode || {})
    .filter(([, v]) => v)
    .reduce((acc, [k]) => ({ ...acc, [k]: true }), {});

  return {
    filename: 'plugin.json',
    content: JSON.stringify({
      plugin: {
        id: `skill-${skill.id}`,
        name: skill.name,
        version: skill.version,
        author: 'universal-skills',
        description: skill.scene.description,

        persona: {
          name: persona.name,
          personality: persona.personality,
          tone: persona.tone,
          on_enter: { steps }
        },

        triggers: [
          { event: 'plugin_activated', action: 'on_enter' }
        ],

        inputs: {
          required,
          optional
        },

        output: {
          directions_count: skill.output.directions,
          include_search_terms: skill.output.include_search,
          include_visual: skill.output.include_visual,
          include_budget_layers: skill.output.include_budget
        },

        entry_question: skill.scene.entry_question,

        daily_mode: dailyModes,

        methodology: {
          human3: {
            description: "HUMAN3.0 四维度三层次全维度用户理解",
            dimensions: ["mind", "body", "spirit", "vocation"],
            principles: ["dynamic_questioning", "cross_quadrant_analysis", "honesty_premise", "no_judgment"]
          },
          karpathy: {
            description: "Karpathy LLM Wiki 三层知识审计",
            layers: ["raw", "wiki", "lint"],
            philosophy: "LLM 是编译器不是检索器。File over App。知识复利增长。"
          }
        }
      }
    }, null, 2)
  };
});

// ─── Hermes 适配器 ───
register('hermes', (skill) => {
  const persona = skill.persona;
  const stepYaml = persona.on_enter.steps.map(s =>
    `      - ${s.step}: "${(s.prompt_template || s.action).replace(/\{name\}/g, persona.name).replace(/"/g, '\\"')}"`
  ).join('\n');
  const inputsYaml = skill.inputs.map(i =>
    `    - name: ${i.key}\n      label: ${i.label}\n      type: ${i.type}\n      required: ${i.required}`
  ).join('\n');
  const dailyModes = Object.entries(persona.daily_mode || {})
    .filter(([, v]) => v)
    .map(([k]) => `    ${k}: true`).join('\n');

  return {
    filename: 'tool.yaml',
    content: `tool:
  id: skill-${skill.id}
  name: ${skill.name}
  version: ${skill.version}
  description: ${skill.scene.description}

  persona:
    name: ${persona.name}
    personality: ${persona.personality}
    tone: ${persona.tone}

  on_enter:
    enabled: ${persona.on_enter.activate}
    steps:
${stepYaml}

  entry_question: "${skill.scene.entry_question}"

  inputs:
${inputsYaml}

  output:
    directions: ${skill.output.directions}
    include_search: ${skill.output.include_search}
    include_visual: ${skill.output.include_visual}
    include_budget: ${skill.output.include_budget}

  daily_mode:
${dailyModes}

  methodology:
    human3:
      enabled: true
      dimensions: [mind, body, spirit, vocation]
      principles: [dynamic_questioning, cross_quadrant_analysis, honesty_premise, no_judgment]
    karpathy:
      enabled: true
      layers: [raw, wiki, lint]
      philosophy: "LLM is a compiler, not a retriever. File over App."
`
  };
});

// ─── Codex 适配器 ───
register('codex', (skill) => {
  const persona = skill.persona;
  const onEnter = persona.on_enter.steps.map(s => ({
    type: s.step,
    message: (s.prompt_template || s.action).replace(/\{name\}/g, persona.name)
  }));
  const required = skill.inputs.filter(i => i.required).map(i => i.key);
  const props = skill.inputs.reduce((acc, i) => ({
    ...acc,
    [i.key]: {
      type: i.type,
      description: i.label
    }
  }), {});

  return {
    filename: 'action.yaml',
    content: `action:
  id: skill-${skill.id}
  name: ${skill.name}
  version: ${skill.version}
  description: ${skill.scene.description}

  persona:
    name: ${persona.name}
    personality: ${persona.personality}
    tone: ${persona.tone}
    on_enter:
${onEnter.map(s => `      - type: ${s.type}\n        message: "${s.message.replace(/"/g, '\\"')}"`).join('\n')}

  trigger:
    on_activate: run_on_enter

  entry_question: "${skill.scene.entry_question}"

  input_schema:
    type: object
    required: [${required.map(r => `"${r}"`).join(', ')}]
    properties:${Object.entries(props).map(([k, v]) => `
      ${k}:
        type: ${v.type}
        description: ${v.description}`).join('')}

  output_schema:
    type: object
    properties:
      directions:
        type: array
        items:
          type: object
        minItems: ${skill.output.directions}
        maxItems: ${skill.output.directions}
      ${skill.output.include_search ? 'search_terms:\n        type: array\n        items: string' : ''}
      pitfalls:
        type: array
        items: string

  daily_mode:
    push_content: ${persona.daily_mode?.virtual_fun || false}
    scene_deduction: ${persona.daily_mode?.scene_deduction || false}

  methodology:
    human3:
      enabled: true
      dimensions: [mind, body, spirit, vocation]
    karpathy:
      enabled: true
      layers: [raw, wiki, lint]
`
  };
});

// ─── 主流程 ───
function loadSkill(skillDir) {
  const yamlPath = path.join(skillDir, 'skill.yaml');
  if (!fs.existsSync(yamlPath)) {
    console.error(`错误: 未找到 ${yamlPath}`);
    process.exit(1);
  }
  const raw = fs.readFileSync(yamlPath, 'utf8');
  return yaml.load(raw);
}

function writeOutput(skillDir, platform, result) {
  const outDir = path.join(skillDir, platform);
  if (!fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true });
  }
  const outPath = path.join(outDir, result.filename);
  fs.writeFileSync(outPath, result.content, 'utf8');
  console.log(`  ✓ ${platform}/${result.filename}`);
}

function main() {
  const args = process.argv.slice(2);
  if (args.length < 1) {
    console.log('用法: node core.js <skill-dir> [platform]');
    process.exit(1);
  }

  const skillDir = path.resolve(args[0]);
  const targetPlatform = args[1];
  const skill = loadSkill(skillDir);

  console.log(`\n📦 ${skill.name} v${skill.version}`);
  console.log(`   朋友: ${skill.persona.name} (${skill.persona.tone})\n`);

  const platforms = targetPlatform ? [targetPlatform] : Object.keys(adapters);

  for (const platform of platforms) {
    if (!adapters[platform]) {
      console.warn(`  ⚠ 未知平台: ${platform}`);
      continue;
    }
    const result = adapters[platform](skill);
    writeOutput(skillDir, platform, result);
  }

  console.log('\n✅ 完成\n');
}

main();
