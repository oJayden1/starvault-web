import { describe, expect, it } from 'vitest';
import { createInMemoryStorage } from '../data/local/browserJsonStorage';
import { SampleStarsProvider } from '../data/local/sampleStarsProvider';
import {
  createCollectionFolder,
  createDefaultPreferences,
  createEmptySnapshot,
  createStarredRepo,
  mergeGitHubUpdate,
  parseVaultLibrarySnapshot,
  parseVaultPreferences,
} from '../data/model/models';
import { GitHubSyncClient } from '../data/remote/githubSyncClient';
import { AiJsonParser } from '../data/remote/ai/aiJsonParser';
import { OpenAiCompatibleProvider } from '../data/remote/ai/aiProvider';
import { CloudPayloadMapper, truncateUtf8Bytes } from '../data/remote/cloud/cloudModels';
import { CloudMergeEngine } from '../data/repository/cloudMergeEngine';
import { StarVaultRepository } from '../data/repository/starVaultRepository';

function encodeBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

describe('StarVaultDataTest (1:1 parity with Android StarVaultDataTest.kt)', () => {
  it('mergeGitHubUpdate_preservesUserAndAiFields', () => {
    const existing = createStarredRepo({
      id: 42,
      fullName: 'octocat/hello-world',
      name: 'hello-world',
      owner: 'octocat',
      description: 'Old description',
      htmlUrl: 'https://github.com/octocat/hello-world',
      language: 'Kotlin',
      stargazersCount: 100,
      githubTopics: ['old'],
      updatedAt: '2026-01-01T00:00:00Z',
      starredOrderIndex: 5,
      aiSummary: 'My preserved AI summary',
      aiTags: ['ai-tag'],
      customTags: ['favorite'],
      collectionId: 'col_android',
      personalNote: 'Do not overwrite this note',
      isAiAnalyzed: true,
    });

    const incoming = createStarredRepo({
      id: 42,
      fullName: 'octocat/hello-world',
      name: 'hello-world',
      owner: 'octocat',
      description: 'Fresh GitHub description',
      htmlUrl: 'https://github.com/octocat/hello-world',
      language: 'Rust',
      stargazersCount: 250,
      githubTopics: ['new-topic'],
      updatedAt: '2026-11-29T08:00:00Z',
      starredOrderIndex: 0,
    });

    const merged = mergeGitHubUpdate(existing, incoming);

    expect(merged.description).toBe('Fresh GitHub description');
    expect(merged.language).toBe('Rust');
    expect(merged.stargazersCount).toBe(250);
    expect(merged.githubTopics).toEqual(['new-topic']);
    expect(merged.starredOrderIndex).toBe(0);
    expect(merged.aiSummary).toBe('My preserved AI summary');
    expect(merged.aiTags).toEqual(['ai-tag']);
    expect(merged.customTags).toEqual(['favorite']);
    expect(merged.collectionId).toBe('col_android');
    expect(merged.personalNote).toBe('Do not overwrite this note');
    expect(merged.isAiAnalyzed).toBe(true);
  });

  it('snapshotSerialization_roundTripPreservesSampleData', () => {
    const initial = SampleStarsProvider.initialSnapshot();
    const encoded = JSON.stringify(initial, null, 2);
    const decoded = parseVaultLibrarySnapshot(JSON.parse(encoded));

    expect(decoded.repos).toHaveLength(5);
    expect(decoded.collections).toHaveLength(3);
    expect(decoded.repos).toEqual(initial.repos);
    expect(decoded.collections).toEqual(initial.collections);
  });

  it('parseNextLinkUrl_extractsRelNextAcrossHeaderFormats', () => {
    const middleHeader =
      '<https://api.github.com/user/starred?per_page=100&page=3>; rel="next", <https://api.github.com/user/starred?per_page=100&page=12>; rel="last"';
    expect(GitHubSyncClient.parseNextLinkUrl(middleHeader)).toBe(
      'https://api.github.com/user/starred?per_page=100&page=3',
    );

    const lastPageHeader =
      '<https://api.github.com/user/starred?per_page=100&page=11>; rel="prev", <https://api.github.com/user/starred?per_page=100&page=1>; rel="first"';
    expect(GitHubSyncClient.parseNextLinkUrl(lastPageHeader)).toBeNull();
    expect(GitHubSyncClient.parseNextLinkUrl(null)).toBeNull();
  });

  it('decodeAndCleanReadme_stripsBadgesImagesAndTruncatesTo1500Chars', () => {
    const rawReadme = [
      '# StarVault',
      '[![CI](https://img.shields.io/badge/ci-passing-green)](https://example.com)',
      '![Banner](https://example.com/banner.png)',
      '<img src="https://example.com/logo.svg" width="120" />',
      '',
      `A clean organizer for GitHub stars. ${'x'.repeat(2000)}`,
    ].join('\n');

    const base64 = encodeBase64Utf8(rawReadme);
    const base64WithNewlines = base64.match(/.{1,60}/g)!.join('\n');

    const cleaned = GitHubSyncClient.decodeAndCleanReadme(base64WithNewlines);
    expect(cleaned).not.toBeNull();
    expect(cleaned!).not.toContain('shields.io');
    expect(cleaned!).not.toContain('banner.png');
    expect(cleaned!).not.toContain('<img');
    expect(cleaned!.startsWith('# StarVault')).toBe(true);
    expect(cleaned!.length).toBe(1500);
  });

  it('mergeSyncedRepos_dropsMocksOnFirstSyncAndRespectsKeepUnstarredToggle', () => {
    const sampleSnapshot = SampleStarsProvider.initialSnapshot();
    const remotePage = [
      createStarredRepo({
        id: 9001,
        fullName: 'kotlin/kotlinx.coroutines',
        name: 'kotlinx.coroutines',
        owner: 'kotlin',
        description: 'Library support for Kotlin coroutines',
        htmlUrl: 'https://github.com/kotlin/kotlinx.coroutines',
        language: 'Kotlin',
        stargazersCount: 13200,
        starredOrderIndex: 0,
      }),
    ];

    const { snapshot: firstSyncSnap } = StarVaultRepository.mergeSyncedRepos(
      sampleSnapshot,
      remotePage,
      false,
      '2026-11-29T09:00:00Z',
    );
    expect(firstSyncSnap.hasRealSyncOccurred).toBe(true);
    expect(firstSyncSnap.repos).toHaveLength(1);
    expect(firstSyncSnap.repos[0]!.id).toBe(9001);

    const annotatedSnap = {
      ...firstSyncSnap,
      repos: firstSyncSnap.repos.map((r) => ({
        ...r,
        personalNote: 'Essential structured concurrency guide',
        customTags: ['async'],
      })),
    };

    const { snapshot: removedSnap, keptUnstarredCount: keptZero } =
      StarVaultRepository.mergeSyncedRepos(
        annotatedSnap,
        [],
        false,
        '2026-11-29T09:05:00Z',
      );
    expect(keptZero).toBe(0);
    expect(removedSnap.repos).toHaveLength(0);

    const { snapshot: keptSnap, keptUnstarredCount: keptOne } =
      StarVaultRepository.mergeSyncedRepos(
        annotatedSnap,
        [],
        true,
        '2026-11-29T09:05:00Z',
      );
    expect(keptOne).toBe(1);
    expect(keptSnap.repos).toHaveLength(1);
    expect(keptSnap.repos[0]!.isUnstarredOnGitHub).toBe(true);
    expect(keptSnap.repos[0]!.personalNote).toBe(
      'Essential structured concurrency guide',
    );
  });

  it('aiJsonParser_stripsFencesNormalizesTagsAndSkipsMalformedBatchItems', () => {
    const singleRaw = [
      '```json',
      '{',
      '  "summary": "Fast Rust-based Python linter and formatter for CI pipelines.",',
      '  "tags": ["#Python", "Rust Tooling", "linter", "extra-fourth-tag"]',
      '}',
      '```',
    ].join('\n');

    const single = AiJsonParser.parseSingleRepoResult(singleRaw);
    expect(single).not.toBeNull();
    expect(single!.summary).toBe(
      'Fast Rust-based Python linter and formatter for CI pipelines.',
    );
    expect(single!.tags).toEqual(['python', 'rust-tooling', 'linter']);

    const batchRaw = [
      '```json',
      '[',
      '  {"id": 1001, "summary": "Official Compose UI samples.", "tags": ["compose", "android"]},',
      '  {"bad_missing_id": true, "summary": "Should be skipped"},',
      '  {"id": 1002, "summary": "Fast Python linter.", "tags": ["python"]}',
      ']',
      '```',
    ].join('\n');

    const errors: string[] = [];
    const batch = AiJsonParser.parseBatchRepoResults(batchRaw, (err) => errors.push(err));
    expect(batch).toHaveLength(2);
    expect(batch[0]!.id).toBe(1001);
    expect(batch[1]!.id).toBe(1002);
    expect(errors).toHaveLength(1);
  });

  it('compactSearchIndex_formatsAndTruncatesEachLineTo140Chars', () => {
    const longRepo = createStarredRepo({
      id: 555,
      fullName: 'immich-app/immich',
      name: 'immich',
      owner: 'immich-app',
      description:
        'High performance self-hosted photo and video management solution with mobile backup and AI face recognition features across devices',
      htmlUrl: 'https://github.com/immich-app/immich',
      language: 'TypeScript',
      aiTags: ['photos', 'self-hosted', 'backup'],
    });

    const index = AiJsonParser.buildCompactSearchIndex([longRepo]);
    const lines = index.split('\n');
    expect(lines).toHaveLength(1);
    expect(
      lines[0]!.startsWith('555|immich-app/immich|TypeScript|photos,self-hosted,backup|'),
    ).toBe(true);
    expect(lines[0]!.length).toBeLessThanOrEqual(140);
  });

  it('aiSearchParser_andOpenAiEndpointResolution_workCleanly', () => {
    const searchRaw = [
      '```json',
      '[',
      '  {"id": 77, "reason": "Self-hosted Go photo backup server matching your query."},',
      '  {"id": 88, "reason": "Lightweight photo gallery."}',
      ']',
      '```',
    ].join('\n');

    const matches = AiJsonParser.parseAiSearchResults(searchRaw);
    expect(matches).toHaveLength(2);
    expect(matches[0]!.id).toBe(77);
    expect(matches[0]!.reason).toContain('Go');

    expect(OpenAiCompatibleProvider.resolveOpenAiEndpoint('')).toBe(
      OpenAiCompatibleProvider.DEFAULT_ENDPOINT,
    );
    expect(
      OpenAiCompatibleProvider.resolveOpenAiEndpoint('https://openrouter.ai/api/v1'),
    ).toBe('https://openrouter.ai/api/v1/chat/completions');
    expect(
      OpenAiCompatibleProvider.resolveOpenAiEndpoint(
        'https://api.openai.com/v1/chat/completions',
      ),
    ).toBe('https://api.openai.com/v1/chat/completions');
  });

  it('mergeImportedBackup_restoresEmptyLibraryAndMergesIntoSyncedLibrary', () => {
    const backupRepo = createStarredRepo({
      id: 501,
      fullName: 'compose/material3-catalog',
      name: 'material3-catalog',
      owner: 'compose',
      description: 'Catalog',
      htmlUrl: 'https://github.com/compose/material3-catalog',
      language: 'Kotlin',
      aiSummary: 'Restored AI summary',
      aiTags: ['compose', 'ui'],
      customTags: ['must-read'],
      collectionId: 'col_custom',
      personalNote: 'Great M3 patterns',
      isAiAnalyzed: true,
    });
    const backupFolder = createCollectionFolder({
      id: 'col_custom',
      name: 'Design Systems',
      iconName: 'palette',
    });
    const backupSnapshot = createEmptySnapshot({
      repos: [backupRepo],
      collections: [backupFolder],
      hasRealSyncOccurred: true,
      isPreviewDismissed: true,
    });

    // Case 1: Empty or un-synced device restores full backup directly
    const emptyCurrent = createEmptySnapshot({
      repos: [],
      hasRealSyncOccurred: false,
    });
    const restored = StarVaultRepository.mergeImportedBackup(
      emptyCurrent,
      backupSnapshot,
    );
    expect(restored.repos).toHaveLength(1);
    expect(restored.repos[0]!.aiSummary).toBe('Restored AI summary');
    expect(restored.repos[0]!.collectionId).toBe('col_custom');

    // Case 2: Already-synced device merges notes, tags, AI fields, and collections without losing newer local data
    const syncedCurrent = createEmptySnapshot({
      repos: [
        createStarredRepo({
          id: 501,
          fullName: 'compose/material3-catalog',
          name: 'material3-catalog',
          owner: 'compose',
          description: 'Updated GitHub description',
          htmlUrl: 'https://github.com/compose/material3-catalog',
          stargazersCount: 9999,
          customTags: ['android'],
        }),
      ],
      collections: [
        createCollectionFolder({
          id: 'col_existing',
          name: 'Existing',
          iconName: 'folder',
        }),
      ],
      hasRealSyncOccurred: true,
      isPreviewDismissed: true,
    });
    const merged = StarVaultRepository.mergeImportedBackup(
      syncedCurrent,
      backupSnapshot,
    );
    expect(merged.collections).toHaveLength(2);
    const mergedRepo = merged.repos.find((r) => r.id === 501)!;
    expect(mergedRepo.description).toBe('Updated GitHub description');
    expect(mergedRepo.aiSummary).toBe('Restored AI summary');
    expect(mergedRepo.personalNote).toBe('Great M3 patterns');
    expect(mergedRepo.collectionId).toBe('col_custom');
    expect(mergedRepo.customTags).toEqual(expect.arrayContaining(['android', 'must-read']));
    expect(mergedRepo.isAiAnalyzed).toBe(true);
  });

  it('parseDeltaPage_stopsOnKnownIdAndCollectsOnlyNewRepos', () => {
    const client = new GitHubSyncClient();
    const pageJson = JSON.stringify([
      {
        id: 999,
        name: 'brand-new',
        full_name: 'dev/brand-new',
        owner: { login: 'dev' },
        description: 'Brand new repo',
        html_url: 'https://github.com/dev/brand-new',
        language: 'Kotlin',
        stargazers_count: 42,
        topics: ['kotlin'],
        updated_at: '2026-11-29T09:00:00Z',
      },
      {
        id: 100,
        name: 'already-known',
        full_name: 'dev/already-known',
        owner: { login: 'dev' },
        description: 'Already local',
        html_url: 'https://github.com/dev/already-known',
        language: 'Rust',
        stargazers_count: 1200,
        topics: [],
        updated_at: '2026-11-28T09:00:00Z',
      },
    ]);

    const { newRepos, encounteredKnown } = client.parseDeltaPage(
      pageJson,
      new Set([100]),
    );
    expect(encounteredKnown).toBe(true);
    expect(newRepos).toHaveLength(1);
    expect(newRepos[0]!.id).toBe(999);

    const { newRepos: allNew, encounteredKnown: encounteredNone } =
      client.parseDeltaPage(pageJson, new Set([555]));
    expect(encounteredNone).toBe(false);
    expect(allNew).toHaveLength(2);
  });

  it('mergeDeltaSyncedRepos_prependsNewReposShiftsOrderAndPreservesLocalFields', () => {
    const existingRepo = createStarredRepo({
      id: 100,
      fullName: 'dev/existing',
      name: 'existing',
      owner: 'dev',
      htmlUrl: 'https://github.com/dev/existing',
      starredOrderIndex: 0,
      aiSummary: 'Keep me',
      aiTags: ['kept'],
      customTags: ['fav'],
      collectionId: 'col_dev',
      personalNote: 'Important local note',
      isAiAnalyzed: true,
    });
    const currentSnapshot = createEmptySnapshot({
      repos: [existingRepo],
      hasRealSyncOccurred: true,
      isPreviewDismissed: true,
    });
    const newlyStarred = [
      createStarredRepo({
        id: 201,
        fullName: 'dev/newest',
        name: 'newest',
        owner: 'dev',
        htmlUrl: 'https://github.com/dev/newest',
      }),
      createStarredRepo({
        id: 200,
        fullName: 'dev/second-newest',
        name: 'second-newest',
        owner: 'dev',
        htmlUrl: 'https://github.com/dev/second-newest',
      }),
    ];

    const { snapshot: merged, addedIds } = StarVaultRepository.mergeDeltaSyncedRepos(
      currentSnapshot,
      newlyStarred,
      '2026-11-29T10:00:00Z',
    );

    expect(addedIds).toEqual([201, 200]);
    expect(merged.repos).toHaveLength(3);
    expect(merged.repos[0]!.id).toBe(201);
    expect(merged.repos[0]!.starredOrderIndex).toBe(0);
    expect(merged.repos[1]!.id).toBe(200);
    expect(merged.repos[1]!.starredOrderIndex).toBe(1);
    expect(merged.repos[2]!.id).toBe(100);
    expect(merged.repos[2]!.starredOrderIndex).toBe(2);
    expect(merged.repos[2]!.aiSummary).toBe('Keep me');
    expect(merged.repos[2]!.personalNote).toBe('Important local note');
    expect(merged.repos[2]!.collectionId).toBe('col_dev');
  });

  it('vaultPreferences_defaultsAutoSyncOnAndParsesLegacySettingsJson', () => {
    const legacyJson = '{"githubPat":"ghp_abc","keepUnstarredWithNotes":true}';
    const decoded = parseVaultPreferences(JSON.parse(legacyJson));
    expect(decoded.autoSyncEnabled).toBe(true);
    expect(decoded.lastSyncTimestamp).toBe(0);
    expect(decoded.keepUnstarredWithNotes).toBe(true);
    expect(decoded.themeMode).toBe('system');
  });

  it('repository_exportImportAndMutationsWorkWithInMemoryStorage', async () => {
    const storage = createInMemoryStorage();
    const repo = new StarVaultRepository({ storage, batchDelayMs: 0 });
    expect(repo.getLibrary().repos).toHaveLength(5);

    await repo.updatePersonalNote(1001, 'Updated web note');
    await repo.addCustomTag(1001, '#web-test');
    const created = await repo.createCollection('Web Tools', 'globe', 1001);
    expect(created).not.toBeNull();

    const updated = repo.getLibrary().repos.find((r) => r.id === 1001)!;
    expect(updated.personalNote).toBe('Updated web note');
    expect(updated.customTags).toContain('web-test');
    expect(updated.collectionId).toBe(created!.id);

    const exported = repo.exportLibraryJson();
    const repo2 = new StarVaultRepository({
      storage: createInMemoryStorage(),
      batchDelayMs: 0,
    });
    const count = await repo2.importLibraryJson(exported);
    expect(count).toBe(5);
    expect(repo2.getLibrary().repos.find((r) => r.id === 1001)!.personalNote).toBe(
      'Updated web note',
    );
    repo.dispose();
    repo2.dispose();
  });

  it('cloudMergePreferences_mergesTokensNonDestructivelyAndPreservesLocalSyncTimestamp', () => {
    const local = createDefaultPreferences({
      githubPat: 'ghp_local_only',
      aiProvider: 'GEMINI',
      aiApiKey: '',
      aiModelId: 'gemini-3.5-flash-lite',
      lastSyncTimestamp: 99_999,
      prefsUpdatedAtMillis: 1_000,
    });
    const cloud = {
      id: 'preferences',
      userId: 'uid_1',
      githubPat: '',
      aiProvider: 'OPENAI_COMPATIBLE',
      aiApiKey: 'sk-cloud-key',
      aiModelId: 'gpt-4o-mini',
      customBaseUrl: 'https://openrouter.ai/api/v1/chat/completions',
      keepUnstarredWithNotes: true,
      autoSyncEnabled: false,
      prefsUpdatedAtMillis: 2_000,
    };

    const result = CloudMergeEngine.mergePreferences(local, cloud);
    expect(result.shouldPushToCloud).toBe(true);
    expect(result.merged.githubPat).toBe('ghp_local_only');
    expect(result.merged.aiApiKey).toBe('sk-cloud-key');
    expect(result.merged.aiProvider).toBe('OPENAI_COMPATIBLE');
    expect(result.merged.aiModelId).toBe('gpt-4o-mini');
    expect(result.merged.keepUnstarredWithNotes).toBe(true);
    expect(result.merged.autoSyncEnabled).toBe(false);
    expect(result.merged.lastSyncTimestamp).toBe(99_999);
    expect(result.merged.prefsUpdatedAtMillis).toBe(2_000);
  });

  it('cloudMergeLibrary_unionsTagsNotesFoldersAndOverlaysPendingMetaOnGitHubSync', () => {
    const localFolder = createCollectionFolder({
      id: 'col_local',
      name: 'Local Only',
      iconName: 'folder',
      updatedAtMillis: 1_500,
    });
    const localRepo = createStarredRepo({
      id: 101,
      fullName: 'kotlin/compose',
      name: 'compose',
      owner: 'kotlin',
      htmlUrl: 'https://github.com/kotlin/compose',
      customTags: ['Android', 'ui'],
      personalNote: 'Local note',
      metaUpdatedAtMillis: 1_500,
    });
    const localSnap = createEmptySnapshot({
      repos: [localRepo],
      collections: [localFolder],
      hasRealSyncOccurred: true,
      isPreviewDismissed: true,
      deletedCollectionIds: { col_old: 3_000 },
    });

    const cloudFolders = [
      {
        id: 'col_cloud',
        userId: 'uid_1',
        name: 'Cloud AI',
        iconName: 'auto_awesome',
        deleted: false,
        clientUpdatedAtMillis: 2_000,
      },
      {
        id: 'col_old',
        userId: 'uid_1',
        name: 'Old Folder',
        iconName: 'folder',
        deleted: false,
        clientUpdatedAtMillis: 1_000,
      },
    ];
    const cloudMeta = [
      {
        id: '101',
        userId: 'uid_1',
        collectionId: 'col_cloud',
        aiSummary: 'Compose toolkit',
        aiTags: ['compose', 'kotlin'],
        customTags: ['ui', 'jetpack'],
        personalNote: '',
        aiAnalyzed: true,
        clientUpdatedAtMillis: 2_000,
      },
      {
        id: '202',
        userId: 'uid_1',
        collectionId: 'col_cloud',
        aiSummary: 'Pending repo summary',
        aiTags: ['ai'],
        customTags: ['saved-on-other-device'],
        personalNote: 'Sync me when GitHub stars arrive',
        aiAnalyzed: true,
        clientUpdatedAtMillis: 2_500,
      },
    ];

    const mergedResult = CloudMergeEngine.mergeLibraryWithCloud(
      localSnap,
      cloudFolders,
      cloudMeta,
      'INITIAL_MERGE',
    );

    expect(mergedResult.mergedSnapshot.collections.map((c) => c.id)).toEqual([
      'col_cloud',
      'col_local',
    ]);
    expect(mergedResult.deletedTombstonesToPush).toHaveProperty('col_old');
    expect(mergedResult.foldersToPush.map((f) => f.id)).toEqual(['col_local']);

    const repo101 = mergedResult.mergedSnapshot.repos.find((r) => r.id === 101)!;
    expect(repo101.customTags).toEqual(['Android', 'ui', 'jetpack']);
    expect(repo101.aiTags).toEqual(['compose', 'kotlin']);
    expect(repo101.personalNote).toBe('Local note');
    expect(repo101.aiSummary).toBe('Compose toolkit');
    expect(repo101.collectionId).toBe('col_cloud');
    expect(repo101.isAiAnalyzed).toBe(true);

    expect(mergedResult.mergedSnapshot.pendingCloudRepoMeta['202']).toBeDefined();
    const { snapshot: afterGitHubSync } = StarVaultRepository.mergeSyncedRepos(
      mergedResult.mergedSnapshot,
      [
        createStarredRepo({
          id: 101,
          fullName: 'kotlin/compose',
          name: 'compose',
          owner: 'kotlin',
          htmlUrl: 'https://github.com/kotlin/compose',
        }),
        createStarredRepo({
          id: 202,
          fullName: 'ai/toolkit',
          name: 'toolkit',
          owner: 'ai',
          htmlUrl: 'https://github.com/ai/toolkit',
        }),
      ],
      false,
      '2026-12-08T20:00:00Z',
    );
    const synced202 = afterGitHubSync.repos.find((r) => r.id === 202)!;
    expect(synced202.aiSummary).toBe('Pending repo summary');
    expect(synced202.personalNote).toBe('Sync me when GitHub stars arrive');
    expect(synced202.collectionId).toBe('col_cloud');
    expect(Object.keys(afterGitHubSync.pendingCloudRepoMeta)).toHaveLength(0);
  });

  it('cloudPayloadMapper_neverIncludesDocumentIdOrNullValues', () => {
    const repo = createStarredRepo({
      id: 777,
      fullName: 'user/repo',
      name: 'repo',
      owner: 'user',
      htmlUrl: 'https://github.com/user/repo',
      collectionId: null,
      aiSummary: null,
      aiTags: ['a', 'b'],
      customTags: ['c'],
      personalNote: 'note',
      isAiAnalyzed: true,
      metaUpdatedAtMillis: 1234,
    });
    const createMap = CloudPayloadMapper.repoMetaCreateMap('uid_abc', repo);
    expect('id' in createMap).toBe(false);
    expect('collectionId' in createMap).toBe(false);
    expect('aiSummary' in createMap).toBe(false);
    expect('isAiAnalyzed' in createMap).toBe(false);
    expect('aiAnalyzed' in createMap).toBe(true);
    expect(createMap.userId).toBe('uid_abc');
  });

  it('truncateUtf8Bytes_respectsMultiByteEmojiBoundaries', () => {
    const emojis = '🚀'.repeat(20); // 4 bytes each = 80 bytes
    const truncated = truncateUtf8Bytes(emojis, 64);
    expect(new TextEncoder().encode(truncated).length).toBeLessThanOrEqual(64);
    expect(truncated).toBe('🚀'.repeat(16));
  });

  it('resolveOpenAiEndpoint_stripsTrailingSlash', () => {
    expect(
      OpenAiCompatibleProvider.resolveOpenAiEndpoint(
        'https://api.openai.com/v1/chat/completions/',
      ),
    ).toBe('https://api.openai.com/v1/chat/completions');
  });

  it('resetAllAiAnalysisFlags_bumpsMetaUpdatedAtMillis', async () => {
    let clock = 50_000;
    const repo = new StarVaultRepository({
      storage: createInMemoryStorage(),
      clockMillis: () => clock,
      batchDelayMs: 0,
      cloudSync: null,
    });
    await repo.resetAllAiAnalysisFlags();
    expect(repo.getLibrary().repos.every((r) => !r.isAiAnalyzed && r.metaUpdatedAtMillis === 50_000)).toBe(
      true,
    );
    repo.dispose();
  });
});
