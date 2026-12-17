---
description: Inspect or control the Actor-Critic loop for this session
argument-hint: status | on | off | reset | framing | mid-task | max | model | actor-lang | critic-lang
allowed-tools: []
---

This command is handled by the plugin's UserPromptSubmit hook before model invocation. Use the requested subcommand: `status`, `on`, `off`, `reset`, `framing <user|critique>`, `mid-task <critic|actor>`, `max <n>`, `model <id|default>`, `actor-lang <locale|default>`, or `critic-lang <locale|default>`. The UserPromptSubmit hook handles these before model invocation. If the hook has not handled the input, explain that the plugin hook may not be active; do not claim state changed.
