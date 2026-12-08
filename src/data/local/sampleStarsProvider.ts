import {
  type CollectionFolder,
  type StarredRepo,
  type VaultLibrarySnapshot,
  createStarredRepo,
} from '../model/models';

export const defaultCollections: readonly CollectionFolder[] = [
  { id: 'col_android', name: 'Android & Kotlin', iconName: 'code', updatedAtMillis: 0 },
  { id: 'col_devtools', name: 'Dev Tools', iconName: 'terminal', updatedAtMillis: 0 },
  { id: 'col_design', name: 'Design Systems', iconName: 'palette', updatedAtMillis: 0 },
];

export const sampleRepos: readonly StarredRepo[] = [
  createStarredRepo({
    id: 1001,
    fullName: 'android/compose-samples',
    name: 'compose-samples',
    owner: 'android',
    description:
      'Official Jetpack Compose samples showcasing Material 3, adaptive layouts, and animations.',
    htmlUrl: 'https://github.com/android/compose-samples',
    language: 'Kotlin',
    stargazersCount: 19840,
    githubTopics: ['android', 'jetpack-compose', 'material3'],
    updatedAt: '2026-11-18T14:22:00Z',
    starredOrderIndex: 0,
    aiSummary:
      'Curated official Jetpack Compose reference apps covering adaptive layouts, state management, and Material 3.',
    aiTags: ['jetpack-compose', 'material3', 'reference'],
    customTags: ['android-ui'],
    collectionId: 'col_android',
    personalNote: 'Check JetNews and Crane for adaptive NavigationRail patterns.',
    isAiAnalyzed: true,
  }),
  createStarredRepo({
    id: 1002,
    fullName: 'astral-sh/ruff',
    name: 'ruff',
    owner: 'astral-sh',
    description:
      'An extremely fast Python linter and code formatter, written in Rust.',
    htmlUrl: 'https://github.com/astral-sh/ruff',
    language: 'Rust',
    stargazersCount: 34210,
    githubTopics: ['python', 'linter', 'formatter', 'rust'],
    updatedAt: '2026-11-26T09:40:00Z',
    starredOrderIndex: 1,
    aiSummary:
      'Drop-in replacement for Flake8, Black, and isort written in Rust—runs 10–100x faster on CI.',
    aiTags: ['linter', 'python-tooling'],
    customTags: ['cli'],
    collectionId: 'col_devtools',
    personalNote: 'Great pyproject.toml defaults for new backend scripts.',
    isAiAnalyzed: true,
  }),
  createStarredRepo({
    id: 1003,
    fullName: 'huggingface/transformers',
    name: 'transformers',
    owner: 'huggingface',
    description:
      'State-of-the-art Machine Learning for PyTorch, TensorFlow, and JAX with thousands of pretrained models.',
    htmlUrl: 'https://github.com/huggingface/transformers',
    language: 'Python',
    stargazersCount: 136500,
    githubTopics: ['nlp', 'deep-learning', 'pytorch', 'llm'],
    updatedAt: '2026-11-28T18:10:00Z',
    starredOrderIndex: 2,
    aiSummary: null,
    aiTags: [],
    customTags: ['ml', 'inference'],
    collectionId: null,
    personalNote: '',
    isAiAnalyzed: false,
  }),
  createStarredRepo({
    id: 1004,
    fullName: 'shadcn-ui/ui',
    name: 'ui',
    owner: 'shadcn-ui',
    description:
      'Beautifully designed components that you can copy and paste into your apps. Accessible. Customizable.',
    htmlUrl: 'https://github.com/shadcn-ui/ui',
    language: 'TypeScript',
    stargazersCount: 78150,
    githubTopics: ['react', 'tailwind', 'components', 'design-system'],
    updatedAt: '2026-11-21T11:05:00Z',
    starredOrderIndex: 3,
    aiSummary:
      'Copy-pasteable accessible React component primitives built on Radix UI and Tailwind CSS.',
    aiTags: ['design-system', 'components', 'accessibility'],
    customTags: [],
    collectionId: 'col_design',
    personalNote: '',
    isAiAnalyzed: true,
  }),
  createStarredRepo({
    id: 1005,
    fullName: 'ggml-org/llama.cpp',
    name: 'llama.cpp',
    owner: 'ggml-org',
    description:
      'LLM inference in C/C++ with minimal setup and state-of-the-art performance across hardware.',
    htmlUrl: 'https://github.com/ggml-org/llama.cpp',
    language: 'C++',
    stargazersCount: 71840,
    githubTopics: ['llm', 'cpp', 'quantization', 'edge-ai'],
    updatedAt: '2026-11-27T21:30:00Z',
    starredOrderIndex: 4,
    aiSummary:
      'Runs quantized local LLMs efficiently on CPU, Metal, and Vulkan without Python dependencies.',
    aiTags: [],
    customTags: [],
    collectionId: null,
    personalNote: 'Compare Q4_K_M memory footprint on mobile.',
    isAiAnalyzed: true,
  }),
];

export const SampleStarsProvider = {
  defaultCollections,
  sampleRepos,
  initialSnapshot(): VaultLibrarySnapshot {
    return {
      schemaVersion: 1,
      repos: sampleRepos.map((repo) => ({
        ...repo,
        githubTopics: [...repo.githubTopics],
        aiTags: [...repo.aiTags],
        customTags: [...repo.customTags],
      })),
      collections: defaultCollections.map((col) => ({ ...col })),
      hasRealSyncOccurred: false,
      isPreviewDismissed: false,
      lastSyncedAt: null,
      deletedCollectionIds: {},
      pendingCloudRepoMeta: {},
    };
  },
};
