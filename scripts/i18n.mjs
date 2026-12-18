import { PROMPT_PLACEHOLDERS, renderPromptTemplate, validatePromptTemplate } from "./templates.mjs";
export const SUBMIT_FOLLOWUP_TOOL_NAME = "submit_followup";
export const FINISH_TASK_TOOL_NAME = "finish_task";
/** @type {import("./runtime-types.d.ts").SupportedLocale[]} */
export const SUPPORTED_LOCALES = [
  "en",
  "ru",
  "zh-CN",
  "es",
  "pt",
  "fr",
  "de",
  "ja",
  "ko",
  "ar",
  "hi",
];
const HANDOFF_EN = `Call exactly one decision tool: use ${SUBMIT_FOLLOWUP_TOOL_NAME} for the other agent's next instruction, with optional review notes in review, or ${FINISH_TASK_TOOL_NAME} to finish. After a decision is accepted, end the review and call no other decision tool.`;
const HANDOFF_RU = `Вызови ровно один инструмент решения: ${SUBMIT_FOLLOWUP_TOOL_NAME} для следующей инструкции другому агенту (необязательные заметки — в review) или ${FINISH_TASK_TOOL_NAME} для завершения. После принятого решения закончи ревью и не вызывай другие инструменты решения.`;
const HANDOFF_ZH_CN = `恰好调用一个决策工具：使用 ${SUBMIT_FOLLOWUP_TOOL_NAME} 提交给另一代理的下一条指令（可选评审备注放入 review），或使用 ${FINISH_TASK_TOOL_NAME} 完成任务。决策被接受后立即结束评审，不要再调用其他决策工具。`;
const HANDOFF_ES = `Llama exactamente a una herramienta de decisión: usa ${SUBMIT_FOLLOWUP_TOOL_NAME} para la siguiente instrucción del otro agente (notas opcionales en review) o ${FINISH_TASK_TOOL_NAME} para terminar. Tras aceptar una decisión, finaliza la revisión y no llames a otra herramienta de decisión.`;
const HANDOFF_PT = `Chame exatamente uma ferramenta de decisão: use ${SUBMIT_FOLLOWUP_TOOL_NAME} para a próxima instrução do outro agente (notas opcionais em review) ou ${FINISH_TASK_TOOL_NAME} para concluir. Após uma decisão ser aceita, encerre a revisão e não chame outra ferramenta de decisão.`;
const HANDOFF_FR = `Appelle exactement un outil de décision : utilise ${SUBMIT_FOLLOWUP_TOOL_NAME} pour la prochaine instruction destinée à l'autre agent (notes facultatives dans review), ou ${FINISH_TASK_TOOL_NAME} pour terminer. Après acceptation d'une décision, termine la revue et n'appelle aucun autre outil de décision.`;
const HANDOFF_DE = `Rufe genau ein Entscheidungswerkzeug auf: Verwende ${SUBMIT_FOLLOWUP_TOOL_NAME} für die nächste Anweisung an den anderen Agenten (optionale Hinweise in review) oder ${FINISH_TASK_TOOL_NAME} zum Abschließen. Beende die Prüfung nach Annahme einer Entscheidung und rufe kein weiteres Entscheidungswerkzeug auf.`;
const HANDOFF_JA = `判断ツールは必ず1つだけ呼び出してください。別のエージェントへの次の指示には ${SUBMIT_FOLLOWUP_TOOL_NAME}（任意のレビュー注記は review）、完了には ${FINISH_TASK_TOOL_NAME} を使います。判断が受理されたらレビューを終了し、他の判断ツールを呼び出さないでください。`;
const HANDOFF_KO = `결정 도구는 정확히 하나만 호출하세요. 다른 에이전트의 다음 지시에는 ${SUBMIT_FOLLOWUP_TOOL_NAME}(선택적 검토 메모는 review), 완료에는 ${FINISH_TASK_TOOL_NAME}을 사용하세요. 결정이 수락되면 검토를 종료하고 다른 결정 도구를 호출하지 마세요.`;
const HANDOFF_AR = `استدعِ أداة قرار واحدة فقط: استخدم ${SUBMIT_FOLLOWUP_TOOL_NAME} للتعليمة التالية للوكيل الآخر (وملاحظات المراجعة الاختيارية في review)، أو ${FINISH_TASK_TOOL_NAME} للإنهاء. بعد قبول القرار، أنهِ المراجعة ولا تستدعِ أداة قرار أخرى.`;
const HANDOFF_HI = `केवल एक निर्णय टूल कॉल करें: दूसरे एजेंट के अगले निर्देश के लिए ${SUBMIT_FOLLOWUP_TOOL_NAME} (वैकल्पिक समीक्षा नोट review में), या पूरा करने के लिए ${FINISH_TASK_TOOL_NAME}। निर्णय स्वीकार होने के बाद समीक्षा समाप्त करें और कोई दूसरा निर्णय टूल न बुलाएँ।`;
const CLARITY_EN = "Keep it clear, but simplify as possible.";
const CLARITY_RU = "Пиши ясно, но максимально просто.";
const CLARITY_ZH_CN = "保持表达清晰，但尽量简洁。";
const CLARITY_ES = "Mantenlo claro, pero simplifica tanto como sea posible.";
const CLARITY_PT = "Mantenha a clareza, mas simplifique o máximo possível.";
const CLARITY_FR = "Reste clair, mais simplifie autant que possible.";
const CLARITY_DE = "Formuliere klar, aber vereinfache so weit wie möglich.";
const CLARITY_JA = "明確さを保ちつつ、可能な限り簡潔にしてください。";
const CLARITY_KO = "명확하게 작성하되 가능한 한 단순하게 유지하세요.";
const CLARITY_AR = "اجعل كلامك واضحًا، ولكن بسّطه قدر الإمكان.";
const CLARITY_HI = "इसे स्पष्ट रखें, लेकिन जितना संभव हो उतना सरल रखें।";
const COMPLETION_EN = `When the task is finished, call ${FINISH_TASK_TOOL_NAME} with a short completion message in summary.`;
const COMPLETION_RU = `Когда задача завершена, вызови ${FINISH_TASK_TOOL_NAME} с коротким сообщением о завершении в summary.`;
const COMPLETION_ZH_CN = `当任务完成时，调用 ${FINISH_TASK_TOOL_NAME} 并在 summary 中提供简短的完成消息。`;
const COMPLETION_ES = `Cuando la tarea esté terminada, llama a ${FINISH_TASK_TOOL_NAME} con un mensaje breve de finalización en summary.`;
const COMPLETION_PT = `Quando a tarefa estiver concluída, chame ${FINISH_TASK_TOOL_NAME} com uma mensagem curta de conclusão em summary.`;
const COMPLETION_FR = `Lorsque la tâche est terminée, appelle ${FINISH_TASK_TOOL_NAME} avec un court message de fin dans summary.`;
const COMPLETION_DE = `Wenn die Aufgabe abgeschlossen ist, rufe ${FINISH_TASK_TOOL_NAME} mit einer kurzen Abschlussnachricht in summary auf.`;
const COMPLETION_JA = `タスクが完了したら、summary に短い完了メッセージを添えて ${FINISH_TASK_TOOL_NAME} を呼び出してください。`;
const COMPLETION_KO = `작업이 완료되면 summary에 짧은 완료 메시지를 담아 ${FINISH_TASK_TOOL_NAME}를 호출하세요.`;
const COMPLETION_AR = `عند اكتمال المهمة، استدعِ ${FINISH_TASK_TOOL_NAME} مع رسالة إكمال قصيرة في summary.`;
const COMPLETION_HI = `जब कार्य पूरा हो जाए, तो summary में एक संक्षिप्त समापन संदेश के साथ ${FINISH_TASK_TOOL_NAME} कॉल करें।`;
const CRITIC_TASK_TEMPLATES = {
  en: "You are in the same working dir. Verify implementation correctness. {{handoffInstruction}} {{completionInstruction}} {{clarityInstruction}}",
  ru: "Ты в той же рабочей директории. Проверь корректность реализации. {{handoffInstruction}} {{completionInstruction}} {{clarityInstruction}}",
  "zh-CN":
    "你在同一个工作目录中。验证实现的正确性。{{handoffInstruction}}{{completionInstruction}}{{clarityInstruction}}",
  es: "Estás en el mismo directorio de trabajo. Verifica la corrección de la implementación. {{handoffInstruction}} {{completionInstruction}} {{clarityInstruction}}",
  pt: "Você está no mesmo diretório de trabalho. Verifique a correção da implementação. {{handoffInstruction}} {{completionInstruction}} {{clarityInstruction}}",
  fr: "Tu es dans le même répertoire de travail. Vérifie l'exactitude de l'implémentation. {{handoffInstruction}} {{completionInstruction}} {{clarityInstruction}}",
  de: "Du befindest dich im selben Arbeitsverzeichnis. Überprüfe die Korrektheit der Implementierung. {{handoffInstruction}} {{completionInstruction}} {{clarityInstruction}}",
  ja: "同じ作業ディレクトリにいます。実装の正確性を確認してください。{{handoffInstruction}}{{completionInstruction}}{{clarityInstruction}}",
  ko: "같은 작업 디렉터리에 있습니다. 구현의 정확성을 검증하세요. {{handoffInstruction}} {{completionInstruction}} {{clarityInstruction}}",
  ar: "أنت في نفس مجلد العمل. تحقق من صحة التنفيذ. {{handoffInstruction}} {{completionInstruction}} {{clarityInstruction}}",
  hi: "आप उसी कार्यशील निर्देशिका में हैं। कार्यान्वयन की शुद्धता सत्यापित करें। {{handoffInstruction}} {{completionInstruction}} {{clarityInstruction}}",
};
const FORMULATE_TASK_TEMPLATES = {
  en: `You are in the same working dir. Formulate the task for the other coding agent from this query (afterwards verify its output), or call ${FINISH_TASK_TOOL_NAME} if nothing needs to be done. {{handoffInstruction}} {{completionInstruction}} {{clarityInstruction}}`,
  ru: `Ты в той же рабочей директории. Сформулируй задачу для другого агента по этому запросу (затем проверяй его вывод), или вызови ${FINISH_TASK_TOOL_NAME}, если ничего делать не нужно. {{handoffInstruction}} {{completionInstruction}} {{clarityInstruction}}`,
  "zh-CN": `你在同一个工作目录中。根据此请求为另一个编码代理制定任务（之后验证其输出），如果无需执行任何操作则调用 ${FINISH_TASK_TOOL_NAME}。{{handoffInstruction}}{{completionInstruction}}{{clarityInstruction}}`,
  es: `Estás en el mismo directorio de trabajo. Formula la tarea para el otro agente de programación a partir de esta consulta (después verifica su salida), o llama a ${FINISH_TASK_TOOL_NAME} si no hay nada que hacer. {{handoffInstruction}} {{completionInstruction}} {{clarityInstruction}}`,
  pt: `Você está no mesmo diretório de trabalho. Formule a tarefa para o outro agente de programação a partir desta consulta (depois verifique sua saída), ou chame ${FINISH_TASK_TOOL_NAME} se nada precisar ser feito. {{handoffInstruction}} {{completionInstruction}} {{clarityInstruction}}`,
  fr: `Tu es dans le même répertoire de travail. Formule la tâche pour l'autre agent de codage à partir de cette requête (puis vérifie sa sortie), ou appelle ${FINISH_TASK_TOOL_NAME} s'il n'y a rien à faire. {{handoffInstruction}} {{completionInstruction}} {{clarityInstruction}}`,
  de: `Du befindest dich im selben Arbeitsverzeichnis. Formuliere aus dieser Anfrage die Aufgabe für den anderen Coding-Agenten (überprüfe danach dessen Ausgabe), oder rufe ${FINISH_TASK_TOOL_NAME} auf, falls nichts zu tun ist. {{handoffInstruction}} {{completionInstruction}} {{clarityInstruction}}`,
  ja: `同じ作業ディレクトリにいます。このクエリから別のコーディングエージェント向けのタスクを作成してください（その後、出力を確認してください）。何もする必要がなければ ${FINISH_TASK_TOOL_NAME} を呼び出してください。{{handoffInstruction}}{{completionInstruction}}{{clarityInstruction}}`,
  ko: `같은 작업 디렉터리에 있습니다. 이 요청을 바탕으로 다른 코딩 에이전트에게 줄 작업을 구체화하세요(이후 출력을 검증하세요). 할 작업이 없다면 ${FINISH_TASK_TOOL_NAME}를 호출하세요. {{handoffInstruction}} {{completionInstruction}} {{clarityInstruction}}`,
  ar: `أنت في نفس مجلد العمل. صُغ المهمة لوكيل البرمجة الآخر بناءً على هذا الطلب (ثم تحقق من مخرجاته)، أو استدعِ ${FINISH_TASK_TOOL_NAME} إذا لم يكن هناك ما يلزم فعله. {{handoffInstruction}} {{completionInstruction}} {{clarityInstruction}}`,
  hi: `आप उसी कार्यशील निर्देशिका में हैं। इस प्रश्न से दूसरे कोडिंग एजेंट के लिए कार्य तैयार करें (इसके बाद उसके आउटपुट को सत्यापित करें), या यदि कुछ करने की आवश्यकता नहीं है तो ${FINISH_TASK_TOOL_NAME} कॉल करें। {{handoffInstruction}} {{completionInstruction}} {{clarityInstruction}}`,
};
const OPTIONAL_INSTRUCTION_SET = new Set([
  "handoffInstruction",
  "clarityInstruction",
  "completionInstruction",
]);
/** @param {string} template @param {string} handoffInstruction @param {string} clarityInstruction @param {string} completionInstruction */
function renderInitialClause(
  template,
  handoffInstruction,
  clarityInstruction,
  completionInstruction,
) {
  return renderPromptTemplate(
    template,
    PROMPT_PLACEHOLDERS.criticTask,
    { handoffInstruction, clarityInstruction, completionInstruction },
    "template",
    OPTIONAL_INSTRUCTION_SET,
  );
}
/** @type {Record<import("./runtime-types.d.ts").SupportedLocale, import("./runtime-types.d.ts").LocaleMessages>} */
export const LOCALE_DICTIONARIES = {
  en: {
    languageLabel: "English",
    handoffInstruction: HANDOFF_EN,
    clarityInstruction: CLARITY_EN,
    completionInstruction: COMPLETION_EN,
    taskHeader: "# Task other agent is doing",
    outputHeader: "# Its output",
    clarificationHeader: "# User clarification",
    criticTask: renderInitialClause(
      CRITIC_TASK_TEMPLATES.en,
      HANDOFF_EN,
      CLARITY_EN,
      COMPLETION_EN,
    ),
    userQueryHeader: "# User query",
    formulateTask: renderInitialClause(
      FORMULATE_TASK_TEMPLATES.en,
      HANDOFF_EN,
      CLARITY_EN,
      COMPLETION_EN,
    ),
    formulateFollowup: `Formulate the task for the other coding agent from this query, or call ${FINISH_TASK_TOOL_NAME} if nothing needs to be done.`,
    critiqueHeader: "# Agent critique",
    emptyOutputPlaceholder: "(no assistant text output)",
    taskFinishedNote: "Task finished.",
    reviewCheckpointQuestion: "Anything to add before the Critic reviews?",
    respondInLanguage: "Respond in English.",
    criticRespondInLanguage: "Use English as your working language and write review in English.",
    actorFacingLanguageTemplate: "Write prompt for the other agent in {{language}}.",
    mixedLanguageTemplate:
      "Use English as your working language and write review in English, but write prompt for the other agent in {{language}}.",
  },
  ru: {
    languageLabel: "Русский (Russian)",
    handoffInstruction: HANDOFF_RU,
    clarityInstruction: CLARITY_RU,
    completionInstruction: COMPLETION_RU,
    taskHeader: "# Задача другого агента",
    outputHeader: "# Его вывод",
    clarificationHeader: "# Уточнение пользователя",
    criticTask: renderInitialClause(
      CRITIC_TASK_TEMPLATES.ru,
      HANDOFF_RU,
      CLARITY_RU,
      COMPLETION_RU,
    ),
    userQueryHeader: "# Запрос пользователя",
    formulateTask: renderInitialClause(
      FORMULATE_TASK_TEMPLATES.ru,
      HANDOFF_RU,
      CLARITY_RU,
      COMPLETION_RU,
    ),
    formulateFollowup: `Сформулируй задачу для другого агента по этому запросу, или вызови ${FINISH_TASK_TOOL_NAME}, если ничего делать не нужно.`,
    critiqueHeader: "# Критика агента",
    emptyOutputPlaceholder: "(нет текстового вывода ассистента)",
    taskFinishedNote: "Задача завершена.",
    reviewCheckpointQuestion: "Хочешь что-то добавить перед тем, как Критик проведёт ревью?",
    respondInLanguage: "Отвечай на русском языке.",
    criticRespondInLanguage: "Используй русский язык как рабочий и пиши review на русском языке.",
    actorFacingLanguageTemplate: "Поле prompt для другого агента пиши на языке: {{language}}.",
    mixedLanguageTemplate:
      "Используй русский язык как рабочий и для review, но prompt для другого агента пиши на языке: {{language}}.",
  },
  "zh-CN": {
    languageLabel: "简体中文 (Simplified Chinese)",
    handoffInstruction: HANDOFF_ZH_CN,
    clarityInstruction: CLARITY_ZH_CN,
    completionInstruction: COMPLETION_ZH_CN,
    taskHeader: "# 另一个代理正在执行的任务",
    outputHeader: "# 其输出",
    clarificationHeader: "# 用户补充说明",
    criticTask: renderInitialClause(
      CRITIC_TASK_TEMPLATES["zh-CN"],
      HANDOFF_ZH_CN,
      CLARITY_ZH_CN,
      COMPLETION_ZH_CN,
    ),
    userQueryHeader: "# 用户请求",
    formulateTask: renderInitialClause(
      FORMULATE_TASK_TEMPLATES["zh-CN"],
      HANDOFF_ZH_CN,
      CLARITY_ZH_CN,
      COMPLETION_ZH_CN,
    ),
    formulateFollowup: `根据此请求为另一个编码代理制定任务，如果无需执行任何操作则调用 ${FINISH_TASK_TOOL_NAME}。`,
    critiqueHeader: "# 代理评审意见",
    emptyOutputPlaceholder: "(无助手文本输出)",
    taskFinishedNote: "任务已完成。",
    reviewCheckpointQuestion: "在 Critic 审查之前，还有什么要补充的吗？",
    respondInLanguage: "请使用简体中文回复。",
    criticRespondInLanguage: "请使用简体中文作为工作语言并编写 review。",
    actorFacingLanguageTemplate: "发给另一个代理的 prompt 请使用{{language}}编写。",
    mixedLanguageTemplate:
      "请使用简体中文作为工作语言并编写 review，但发给另一个代理的 prompt 请使用{{language}}编写。",
  },
  es: {
    languageLabel: "Español (Spanish)",
    handoffInstruction: HANDOFF_ES,
    clarityInstruction: CLARITY_ES,
    completionInstruction: COMPLETION_ES,
    taskHeader: "# Tarea que realiza el otro agente",
    outputHeader: "# Su salida",
    clarificationHeader: "# Aclaración del usuario",
    criticTask: renderInitialClause(
      CRITIC_TASK_TEMPLATES.es,
      HANDOFF_ES,
      CLARITY_ES,
      COMPLETION_ES,
    ),
    userQueryHeader: "# Consulta del usuario",
    formulateTask: renderInitialClause(
      FORMULATE_TASK_TEMPLATES.es,
      HANDOFF_ES,
      CLARITY_ES,
      COMPLETION_ES,
    ),
    formulateFollowup: `Formula la tarea para el otro agente de programación a partir de esta consulta, o llama a ${FINISH_TASK_TOOL_NAME} si no hay nada que hacer.`,
    critiqueHeader: "# Crítica del agente",
    emptyOutputPlaceholder: "(sin salida de texto del asistente)",
    taskFinishedNote: "Tarea terminada.",
    reviewCheckpointQuestion: "¿Algo que añadir antes de que el Crítico revise?",
    respondInLanguage: "Responde en español.",
    criticRespondInLanguage: "Usa el español como idioma de trabajo y escribe review en español.",
    actorFacingLanguageTemplate: "Escribe prompt para el otro agente en {{language}}.",
    mixedLanguageTemplate:
      "Usa el español como idioma de trabajo y para review, pero escribe prompt para el otro agente en {{language}}.",
  },
  pt: {
    languageLabel: "Português (Portuguese)",
    handoffInstruction: HANDOFF_PT,
    clarityInstruction: CLARITY_PT,
    completionInstruction: COMPLETION_PT,
    taskHeader: "# Tarefa que o outro agente está executando",
    outputHeader: "# Sua saída",
    clarificationHeader: "# Esclarecimento do usuário",
    criticTask: renderInitialClause(
      CRITIC_TASK_TEMPLATES.pt,
      HANDOFF_PT,
      CLARITY_PT,
      COMPLETION_PT,
    ),
    userQueryHeader: "# Consulta do usuário",
    formulateTask: renderInitialClause(
      FORMULATE_TASK_TEMPLATES.pt,
      HANDOFF_PT,
      CLARITY_PT,
      COMPLETION_PT,
    ),
    formulateFollowup: `Formule a tarefa para o outro agente de programação a partir desta consulta, ou chame ${FINISH_TASK_TOOL_NAME} se nada precisar ser feito.`,
    critiqueHeader: "# Crítica do agente",
    emptyOutputPlaceholder: "(sem saída de texto do assistente)",
    taskFinishedNote: "Tarefa concluída.",
    reviewCheckpointQuestion: "Algo a acrescentar antes de o Crítico revisar?",
    respondInLanguage: "Responda em português.",
    criticRespondInLanguage:
      "Use o português como idioma de trabalho e escreva review em português.",
    actorFacingLanguageTemplate: "Escreva prompt para o outro agente em {{language}}.",
    mixedLanguageTemplate:
      "Use o português como idioma de trabalho e para review, mas escreva prompt para o outro agente em {{language}}.",
  },
  fr: {
    languageLabel: "Français (French)",
    handoffInstruction: HANDOFF_FR,
    clarityInstruction: CLARITY_FR,
    completionInstruction: COMPLETION_FR,
    taskHeader: "# Tâche effectuée par l'autre agent",
    outputHeader: "# Sa sortie",
    clarificationHeader: "# Précision de l'utilisateur",
    criticTask: renderInitialClause(
      CRITIC_TASK_TEMPLATES.fr,
      HANDOFF_FR,
      CLARITY_FR,
      COMPLETION_FR,
    ),
    userQueryHeader: "# Requête de l'utilisateur",
    formulateTask: renderInitialClause(
      FORMULATE_TASK_TEMPLATES.fr,
      HANDOFF_FR,
      CLARITY_FR,
      COMPLETION_FR,
    ),
    formulateFollowup: `Formule la tâche pour l'autre agent de codage à partir de cette requête, ou appelle ${FINISH_TASK_TOOL_NAME} s'il n'y a rien à faire.`,
    critiqueHeader: "# Critique de l'agent",
    emptyOutputPlaceholder: "(aucune sortie texte de l'assistant)",
    taskFinishedNote: "Tâche terminée.",
    reviewCheckpointQuestion: "Quelque chose à ajouter avant que le Critique n'examine ?",
    respondInLanguage: "Réponds en français.",
    criticRespondInLanguage:
      "Utilise le français comme langue de travail et rédige review en français.",
    actorFacingLanguageTemplate: "Rédige prompt destiné à l'autre agent en {{language}}.",
    mixedLanguageTemplate:
      "Utilise le français comme langue de travail et pour review, mais rédige prompt destiné à l'autre agent en {{language}}.",
  },
  de: {
    languageLabel: "Deutsch (German)",
    handoffInstruction: HANDOFF_DE,
    clarityInstruction: CLARITY_DE,
    completionInstruction: COMPLETION_DE,
    taskHeader: "# Aufgabe des anderen Agenten",
    outputHeader: "# Seine Ausgabe",
    clarificationHeader: "# Klarstellung des Benutzers",
    criticTask: renderInitialClause(
      CRITIC_TASK_TEMPLATES.de,
      HANDOFF_DE,
      CLARITY_DE,
      COMPLETION_DE,
    ),
    userQueryHeader: "# Benutzeranfrage",
    formulateTask: renderInitialClause(
      FORMULATE_TASK_TEMPLATES.de,
      HANDOFF_DE,
      CLARITY_DE,
      COMPLETION_DE,
    ),
    formulateFollowup: `Formuliere aus dieser Anfrage die Aufgabe für den anderen Coding-Agenten, oder rufe ${FINISH_TASK_TOOL_NAME} auf, falls nichts zu tun ist.`,
    critiqueHeader: "# Agenten-Kritik",
    emptyOutputPlaceholder: "(keine Textausgabe des Assistenten)",
    taskFinishedNote: "Aufgabe abgeschlossen.",
    reviewCheckpointQuestion: "Möchtest du vor dem Review des Kritikers noch etwas hinzufügen?",
    respondInLanguage: "Antworte auf Deutsch.",
    criticRespondInLanguage: "Verwende Deutsch als Arbeitssprache und schreibe review auf Deutsch.",
    actorFacingLanguageTemplate: "Verfasse prompt für den anderen Agenten auf {{language}}.",
    mixedLanguageTemplate:
      "Verwende Deutsch als Arbeitssprache und für review, aber verfasse prompt für den anderen Agenten auf {{language}}.",
  },
  ja: {
    languageLabel: "日本語 (Japanese)",
    handoffInstruction: HANDOFF_JA,
    clarityInstruction: CLARITY_JA,
    completionInstruction: COMPLETION_JA,
    taskHeader: "# 別のエージェントが実行中のタスク",
    outputHeader: "# その出力",
    clarificationHeader: "# ユーザーからの補足",
    criticTask: renderInitialClause(
      CRITIC_TASK_TEMPLATES.ja,
      HANDOFF_JA,
      CLARITY_JA,
      COMPLETION_JA,
    ),
    userQueryHeader: "# ユーザーのクエリ",
    formulateTask: renderInitialClause(
      FORMULATE_TASK_TEMPLATES.ja,
      HANDOFF_JA,
      CLARITY_JA,
      COMPLETION_JA,
    ),
    formulateFollowup: `このクエリから別のコーディングエージェント向けのタスクを作成するか、何もする必要がなければ ${FINISH_TASK_TOOL_NAME} を呼び出してください。`,
    critiqueHeader: "# エージェントの批評",
    emptyOutputPlaceholder: "(アシスタントのテキスト出力なし)",
    taskFinishedNote: "タスクが完了しました。",
    reviewCheckpointQuestion: "クリティックのレビュー前に追加したいことはありますか？",
    respondInLanguage: "日本語で応答してください。",
    criticRespondInLanguage: "作業言語には日本語を使用し、review は日本語で記述してください。",
    actorFacingLanguageTemplate:
      "もう一方のエージェント向けの prompt は {{language}} で記述してください。",
    mixedLanguageTemplate:
      "作業言語と review には日本語を使用し、もう一方のエージェント向けの prompt は {{language}} で記述してください。",
  },
  ko: {
    languageLabel: "한국어 (Korean)",
    handoffInstruction: HANDOFF_KO,
    clarityInstruction: CLARITY_KO,
    completionInstruction: COMPLETION_KO,
    taskHeader: "# 다른 에이전트가 수행 중인 작업",
    outputHeader: "# 에이전트 출력",
    clarificationHeader: "# 사용자 추가 설명",
    criticTask: renderInitialClause(
      CRITIC_TASK_TEMPLATES.ko,
      HANDOFF_KO,
      CLARITY_KO,
      COMPLETION_KO,
    ),
    userQueryHeader: "# 사용자 요청",
    formulateTask: renderInitialClause(
      FORMULATE_TASK_TEMPLATES.ko,
      HANDOFF_KO,
      CLARITY_KO,
      COMPLETION_KO,
    ),
    formulateFollowup: `이 요청을 바탕으로 다른 코딩 에이전트에게 줄 작업을 구체화하거나, 할 작업이 없다면 ${FINISH_TASK_TOOL_NAME}를 호출하세요.`,
    critiqueHeader: "# 에이전트 비평",
    emptyOutputPlaceholder: "(어시스턴트 텍스트 출력 없음)",
    taskFinishedNote: "작업이 완료되었습니다.",
    reviewCheckpointQuestion: "비평가의 검토 전에 추가할 내용이 있나요?",
    respondInLanguage: "한국어로 응답하세요.",
    criticRespondInLanguage: "작업 언어로 한국어를 사용하고 review는 한국어로 작성하세요.",
    actorFacingLanguageTemplate:
      "다른 에이전트에게 전달할 prompt는 {{language}} 언어로 작성하세요.",
    mixedLanguageTemplate:
      "작업 언어와 review에는 한국어를 사용하되, 다른 에이전트에게 전달할 prompt는 {{language}} 언어로 작성하세요.",
  },
  ar: {
    languageLabel: "العربية (Arabic)",
    handoffInstruction: HANDOFF_AR,
    clarityInstruction: CLARITY_AR,
    completionInstruction: COMPLETION_AR,
    taskHeader: "# المهمة التي ينفذها الوكيل الآخر",
    outputHeader: "# مخرجاته",
    clarificationHeader: "# توضيح المستخدم",
    criticTask: renderInitialClause(
      CRITIC_TASK_TEMPLATES.ar,
      HANDOFF_AR,
      CLARITY_AR,
      COMPLETION_AR,
    ),
    userQueryHeader: "# طلب المستخدم",
    formulateTask: renderInitialClause(
      FORMULATE_TASK_TEMPLATES.ar,
      HANDOFF_AR,
      CLARITY_AR,
      COMPLETION_AR,
    ),
    formulateFollowup: `صُغ المهمة لوكيل البرمجة الآخر بناءً على هذا الطلب، أو استدعِ ${FINISH_TASK_TOOL_NAME} إذا لم يكن هناك ما يلزم فعله.`,
    critiqueHeader: "# نقد الوكيل",
    emptyOutputPlaceholder: "(لا توجد مخرجات نصية من المساعد)",
    taskFinishedNote: "اكتملت المهمة.",
    reviewCheckpointQuestion: "هل تريد إضافة شيء قبل أن يراجع الناقد؟",
    respondInLanguage: "أجب باللغة العربية.",
    criticRespondInLanguage: "استخدم اللغة العربية كلغة عمل واكتب review باللغة العربية.",
    actorFacingLanguageTemplate: "اكتب prompt الموجه للوكيل الآخر باللغة: {{language}}.",
    mixedLanguageTemplate:
      "استخدم اللغة العربية كلغة عمل ولحقل review، ولكن اكتب prompt الموجه للوكيل الآخر باللغة: {{language}}.",
  },
  hi: {
    languageLabel: "हिन्दी (Hindi)",
    handoffInstruction: HANDOFF_HI,
    clarityInstruction: CLARITY_HI,
    completionInstruction: COMPLETION_HI,
    taskHeader: "# दूसरे एजेंट द्वारा किया जा रहा कार्य",
    outputHeader: "# उसका आउटपुट",
    clarificationHeader: "# उपयोगकर्ता स्पष्टीकरण",
    criticTask: renderInitialClause(
      CRITIC_TASK_TEMPLATES.hi,
      HANDOFF_HI,
      CLARITY_HI,
      COMPLETION_HI,
    ),
    userQueryHeader: "# उपयोगकर्ता प्रश्न",
    formulateTask: renderInitialClause(
      FORMULATE_TASK_TEMPLATES.hi,
      HANDOFF_HI,
      CLARITY_HI,
      COMPLETION_HI,
    ),
    formulateFollowup: `इस प्रश्न से दूसरे कोडिंग एजेंट के लिए कार्य तैयार करें, या यदि कुछ करने की आवश्यकता नहीं है तो ${FINISH_TASK_TOOL_NAME} कॉल करें।`,
    critiqueHeader: "# एजेंट समीक्षा",
    emptyOutputPlaceholder: "(सहायक का कोई टेक्स्ट आउटपुट नहीं)",
    taskFinishedNote: "कार्य पूरा हुआ।",
    reviewCheckpointQuestion: "आलोचक के रिव्यू से पहले कुछ जोड़ना है?",
    respondInLanguage: "हिन्दी में उत्तर दें।",
    criticRespondInLanguage: "कार्य भाषा के रूप में हिन्दी का उपयोग करें और review हिन्दी में लिखें।",
    actorFacingLanguageTemplate: "दूसरे एजेंट के लिए prompt {{language}} में लिखें।",
    mixedLanguageTemplate:
      "कार्य भाषा और review के लिए हिन्दी का उपयोग करें, लेकिन दूसरे एजेंट के लिए prompt {{language}} में लिखें।",
  },
};
const BCP47_TAG_PATTERN = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;
/** @type {Record<string, import("./runtime-types.d.ts").SupportedLocale>} */
const PRIMARY_SUBTAG_TO_LOCALE = {
  en: "en",
  ru: "ru",
  zh: "zh-CN",
  es: "es",
  pt: "pt",
  fr: "fr",
  de: "de",
  ja: "ja",
  ko: "ko",
  ar: "ar",
  hi: "hi",
};
/**
 * Resolve and validate a BCP-47/POSIX locale tag to a canonical SupportedLocale.
 * - Normalizes underscores to hyphens and case-insensitively matches canonical locales.
 * - Falls back regional/script variants (e.g. "en-US", "pt_BR", "zh-Hans", "zh") by primary subtag.
 * - Throws an explicit validation Error for non-strings, malformed tags, or unsupported languages.
 */
/** @param {unknown} raw @param {string} [fieldName] @returns {import("./runtime-types.d.ts").SupportedLocale} */
export function resolveLocale(raw, fieldName = "locale") {
  if (typeof raw !== "string") {
    throw new Error(`Invalid "${fieldName}": expected locale string`);
  }
  const normalized = raw.trim().replaceAll("_", "-");
  if (normalized.length === 0 || !BCP47_TAG_PATTERN.test(normalized)) {
    throw new Error(
      `Invalid "${fieldName}" ("${raw}"): expected valid BCP-47 locale tag (${SUPPORTED_LOCALES.join(", ")})`,
    );
  }
  const lower = normalized.toLowerCase();
  for (const candidate of SUPPORTED_LOCALES) {
    if (candidate.toLowerCase() === lower) {
      return candidate;
    }
  }
  const primary = lower.split("-")[0];
  const fallback = primary !== undefined ? PRIMARY_SUBTAG_TO_LOCALE[primary] : undefined;
  if (fallback !== undefined) {
    return fallback;
  }
  throw new Error(
    `Invalid "${fieldName}" ("${raw}"): unsupported language (supported: ${SUPPORTED_LOCALES.join(", ")})`,
  );
}
/** @param {unknown} value @returns {value is import("./runtime-types.d.ts").SupportedLocale} */
export function isSupportedLocale(value) {
  return typeof value === "string" && SUPPORTED_LOCALES.some((locale) => locale === value);
}
/** @param {import("./runtime-types.d.ts").SupportedLocale | undefined} locale */
export function getLocaleMessages(locale) {
  return LOCALE_DICTIONARIES[locale ?? "en"];
}
/** @param {import("./runtime-types.d.ts").SupportedLocale | undefined} actorLanguage @param {string | undefined} customTemplate */
export function buildActorLanguageInstruction(actorLanguage, customTemplate) {
  if (customTemplate !== undefined) {
    const label = actorLanguage !== undefined ? getLocaleMessages(actorLanguage).languageLabel : "";
    return renderPromptTemplate(
      customTemplate,
      PROMPT_PLACEHOLDERS.actorLanguageInstruction,
      { language: label },
      "prompts.actorLanguageInstruction",
    );
  }
  if (actorLanguage === undefined) {
    return undefined;
  }
  return getLocaleMessages(actorLanguage).respondInLanguage;
}
/** @param {import("./runtime-types.d.ts").SupportedLocale | undefined} criticLanguage @param {import("./runtime-types.d.ts").SupportedLocale | undefined} actorLanguage @param {Record<string, string> | undefined} templates */
export function buildCriticLanguageInstruction(criticLanguage, actorLanguage, templates) {
  if (criticLanguage === undefined && actorLanguage === undefined) {
    return undefined;
  }
  const criticDict = getLocaleMessages(criticLanguage);
  const criticLabel = criticDict.languageLabel;
  const respondTemplate = templates?.respondInLanguage ?? criticDict.criticRespondInLanguage;
  const actorFacingTemplate =
    templates?.actorFacingLanguageTemplate ?? criticDict.actorFacingLanguageTemplate;
  const mixedTemplate = templates?.mixedLanguageTemplate ?? criticDict.mixedLanguageTemplate;
  if (actorLanguage === undefined) {
    return renderPromptTemplate(
      respondTemplate,
      PROMPT_PLACEHOLDERS.criticRespondInLanguage,
      { criticLanguage: criticLabel },
      "prompts.criticRespondInLanguage",
    );
  }
  const actorLabel = getLocaleMessages(actorLanguage).languageLabel;
  const actorFacingClause = renderPromptTemplate(
    actorFacingTemplate,
    PROMPT_PLACEHOLDERS.criticActorFacingLanguage,
    { language: actorLabel, criticLanguage: criticLabel },
    "prompts.criticActorFacingLanguage",
  );
  if (criticLanguage === undefined) {
    return actorFacingClause;
  }
  if (criticLanguage === actorLanguage) {
    const respondClause = renderPromptTemplate(
      respondTemplate,
      PROMPT_PLACEHOLDERS.criticRespondInLanguage,
      { criticLanguage: criticLabel },
      "prompts.criticRespondInLanguage",
    );
    return `${respondClause} ${actorFacingClause}`;
  }
  return renderPromptTemplate(
    mixedTemplate,
    PROMPT_PLACEHOLDERS.criticMixedLanguage,
    { language: actorLabel, criticLanguage: criticLabel },
    "prompts.criticMixedLanguage",
  );
}
const explicitOverridesRegistry = new WeakMap();
/** @param {object} prompts @returns {Record<string, string>} */
export function getExplicitPromptOverrides(prompts) {
  return explicitOverridesRegistry.get(prompts) ?? {};
}
/** @param {Record<string, unknown> | undefined} overrides @returns {Record<string, string>} */
function validateOverridesRecord(overrides) {
  if (overrides === undefined) {
    return {};
  }
  /** @type {Partial<Record<import("./runtime-types.d.ts").PromptKey, string>>} */
  const validated = {};
  for (const key of Object.keys(PROMPT_PLACEHOLDERS)) {
    if (!Object.hasOwn(PROMPT_PLACEHOLDERS, key)) continue;
    const promptKey = /** @type {import("./runtime-types.d.ts").PromptKey} */ (key);
    const val = overrides[promptKey];
    if (val !== undefined) {
      if (typeof val !== "string") throw new Error(`Invalid prompts.${promptKey}: expected string`);
      validated[promptKey] = validatePromptTemplate(promptKey, val);
    }
  }
  return validated;
}
/**
 * Resolve complete prompt templates, instructions, and headers by message recipient:
 * - Critic-addressed templates and instructions use `criticLanguage` (defaulting to `"en"`).
 * - Actor-addressed templates (`actorInitial`, `critique`, `actorLanguageInstruction`) use `actorLanguage` (defaulting to `"en"`).
 * - Explicit overrides take precedence over localized defaults.
 */
/** @param {import("./runtime-types.d.ts").SupportedLocale | undefined} actorLanguage @param {import("./runtime-types.d.ts").SupportedLocale | undefined} criticLanguage @param {Record<string, unknown> | undefined} overrides */
export function resolveLocalizedPrompts(actorLanguage, criticLanguage, overrides) {
  const validated = validateOverridesRecord(overrides);
  const criticLocale = criticLanguage ?? "en";
  const criticDict = getLocaleMessages(criticLanguage);
  const actorDict = getLocaleMessages(actorLanguage);
  const handoffInstruction = validated.handoffInstruction ?? criticDict.handoffInstruction;
  const clarityInstruction = validated.clarityInstruction ?? criticDict.clarityInstruction;
  const completionInstruction = validated.completionInstruction ?? criticDict.completionInstruction;
  const taskHeader = validated.taskHeader ?? criticDict.taskHeader;
  const outputHeader = validated.outputHeader ?? criticDict.outputHeader;
  const clarificationHeader = validated.clarificationHeader ?? criticDict.clarificationHeader;
  const userQueryHeader = validated.userQueryHeader ?? criticDict.userQueryHeader;
  const critiqueHeader = validated.critiqueHeader ?? actorDict.critiqueHeader;
  const emptyOutputPlaceholder =
    validated.emptyOutputPlaceholder ?? criticDict.emptyOutputPlaceholder;
  const taskFinishedNote =
    validated.taskFinishedNote ??
    getLocaleMessages(actorLanguage ?? criticLanguage).taskFinishedNote;
  const reviewCheckpointQuestion =
    validated.reviewCheckpointQuestion ?? criticDict.reviewCheckpointQuestion;
  const criticTaskTemplate = validated.criticTask ?? CRITIC_TASK_TEMPLATES[criticLocale];
  const criticTask = renderInitialClause(
    criticTaskTemplate,
    handoffInstruction,
    clarityInstruction,
    completionInstruction,
  );
  const formulateTaskTemplate = validated.formulateTask ?? FORMULATE_TASK_TEMPLATES[criticLocale];
  const formulateTask = renderInitialClause(
    formulateTaskTemplate,
    handoffInstruction,
    clarityInstruction,
    completionInstruction,
  );
  const criticRespondInLanguage =
    validated.criticRespondInLanguage ?? criticDict.criticRespondInLanguage;
  const criticActorFacingLanguage =
    validated.criticActorFacingLanguage ?? criticDict.actorFacingLanguageTemplate;
  const criticMixedLanguage = validated.criticMixedLanguage ?? criticDict.mixedLanguageTemplate;
  const actorLanguageInstruction = buildActorLanguageInstruction(
    actorLanguage,
    validated.actorLanguageInstruction,
  );
  const criticLanguageInstruction =
    validated.criticLanguageInstruction !== undefined
      ? renderPromptTemplate(
          validated.criticLanguageInstruction,
          PROMPT_PLACEHOLDERS.criticLanguageInstruction,
          {
            language: actorLanguage !== undefined ? actorDict.languageLabel : "",
            criticLanguage: criticDict.languageLabel,
          },
          "prompts.criticLanguageInstruction",
        )
      : buildCriticLanguageInstruction(criticLanguage, actorLanguage, {
          respondInLanguage: criticRespondInLanguage,
          actorFacingLanguageTemplate: criticActorFacingLanguage,
          mixedLanguageTemplate: criticMixedLanguage,
        });
  const actorInitial = validated.actorInitial ?? "{{task}}\n\n{{languageInstruction}}";
  const clarification = validated.clarification ?? `${clarificationHeader}\n{{clarifications}}`;
  const critique = validated.critique ?? `${critiqueHeader}\n{{followup}}`;
  const criticInitialReview =
    validated.criticInitialReview ??
    `${taskHeader}\n{{task}}\n\n{{clarifications}}\n\n${outputHeader}\n{{output}}\n\n${criticTaskTemplate}\n{{languageInstruction}}`;
  const criticReview =
    validated.criticReview ?? `{{clarifications}}\n\n${outputHeader}\n{{output}}`;
  const formulateInitial =
    validated.formulateInitial ??
    `${userQueryHeader}\n{{task}}\n\n${formulateTaskTemplate}\n{{languageInstruction}}`;
  const formulateFollowup =
    validated.formulateFollowup ??
    `${userQueryHeader}\n{{task}}\n\n${criticDict.formulateFollowup}`;
  const resolved = {
    actorInitial,
    criticInitialReview,
    criticReview,
    formulateInitial,
    formulateFollowup,
    clarification,
    critique,
    handoffInstruction,
    clarityInstruction,
    completionInstruction,
    actorLanguageInstruction,
    criticLanguageInstruction,
    criticRespondInLanguage,
    criticActorFacingLanguage,
    criticMixedLanguage,
    taskHeader,
    outputHeader,
    clarificationHeader,
    criticTask,
    userQueryHeader,
    formulateTask,
    critiqueHeader,
    emptyOutputPlaceholder,
    taskFinishedNote,
    reviewCheckpointQuestion,
  };
  explicitOverridesRegistry.set(resolved, validated);
  return resolved;
}
