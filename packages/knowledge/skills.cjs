// The preview and saved analysis use the same local definition. Responses cannot set its version.
const skills = {
  guide: {
    label: 'Guide', version: 1,
    task: 'Write a self-contained onboarding guide for a senior full-stack engineer. Explain boundaries, dependencies, how a representative request flows, data ownership, design choices and alternatives, maintainability concerns, performance hypotheses and how to measure them, and testing gaps.'
  },
  question: {
    label: 'Ask', version: 1,
    task: 'Answer this engineering question using only the supplied evidence.'
  },
  architecture: {
    label: 'Architecture', version: 1, topics: ['Architecture', 'Tradeoffs'],
    description: 'Map module boundaries, dependencies and design choices.',
    task: 'Explain the entry points, module responsibilities, dependency directions and interfaces. Identify the tradeoffs of one boundary. Separate observed dependencies from assumptions about deployment.',
    files: /(?:^|\/)(?:main|index|app|entry|server|preload|routes?|library|router|controller|module)\./i
  },
  flow: {
    label: 'Data flow', version: 1, topics: ['Execution flow', 'Data'],
    description: 'Trace a request through validation, storage and error handling.',
    task: 'Trace one concrete operation in execution order. Explain the input, validation, transformations, data owner, persistence and result. Describe the failure path. Mark missing steps as unknown.',
    files: /(?:^|\/)(?:routes?|api|handler|controller|library|schema|database|model|store|service|preload|main)\./i
  },
  health: {
    label: 'Engineering health', version: 1, topics: ['Maintainability', 'Performance', 'Testing'],
    description: 'Review maintainability, performance hypotheses and test coverage.',
    task: 'Prioritize concrete maintenance risks, performance hypotheses and testing gaps. For each, cite the affected code, explain the consequence and propose a reproducible check. Do not equate missing samples with missing tests.',
    files: /(?:^|[/.])(?:tests?|specs?|benchmarks?)(?:[/.]|$)/i
  }
};

module.exports = { skills };
