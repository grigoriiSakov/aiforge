import {
  cleanupTemporaryAnswersFile,
  ensureCopierInstalled,
  runCopierCopy,
  unmanagedCopierPaths,
  writeTemporaryAnswersFile
} from "../core/copier.js";
import { applyProfileToConfig, buildCopierAnswers, loadConfig, saveConfig, writeMachineManifest } from "../core/config.js";
import { applyLocalConfig, loadLocalConfig } from "../core/local-config.js";
import { finalizeAfterCopierCopy, previewRetiredGeneratedSurfaces } from "../core/setup.js";
import { cleanupSnapshot, createManagedSnapshot, restoreManagedSnapshot } from "../core/snapshot.js";
import { resolveTemplatePath } from "../core/template.js";
import type { CommandResult, ProjectProfileId } from "../core/types.js";

export async function runUpdateCommand(
  repoRoot: string,
  dryRun: boolean,
  profileId?: ProjectProfileId
): Promise<CommandResult> {
  ensureCopierInstalled();
  const loadedConfig = loadConfig(repoRoot);
  const sharedConfig = profileId ? applyProfileToConfig(loadedConfig, profileId) : loadedConfig;
  const excludedPaths = unmanagedCopierPaths(sharedConfig);
  const config = applyLocalConfig(sharedConfig, loadLocalConfig(repoRoot));
  // Never render machine/user overrides into shared, versioned surfaces.
  const answersFilePath = writeTemporaryAnswersFile(buildCopierAnswers(sharedConfig));

  if (dryRun) {
    try {
      runCopierCopy({
        templatePath: resolveTemplatePath(),
        destinationPath: repoRoot,
        dataFilePath: answersFilePath,
        excludedPaths,
        dryRun: true,
        force: false,
        trust: true
      });
      return {
        ok: true,
        code: 0,
        message: "Dry-run template update completed",
        details: {
          profileId: config.profile.id,
          wouldRemove: previewRetiredGeneratedSurfaces(repoRoot)
        }
      };
    } finally {
      cleanupTemporaryAnswersFile(answersFilePath);
    }
  }

  const snapshot = createManagedSnapshot(repoRoot, config);
  const templatePath = resolveTemplatePath();
  try {
    if (profileId) {
      saveConfig(repoRoot, sharedConfig);
    }
    writeMachineManifest(repoRoot, config);
    runCopierCopy({
      templatePath,
      destinationPath: repoRoot,
      dataFilePath: answersFilePath,
      excludedPaths,
      dryRun: false,
      force: false,
      trust: true
    });
    await finalizeAfterCopierCopy(repoRoot, templatePath, config);
  } catch (error) {
    restoreManagedSnapshot(repoRoot, snapshot);
    throw error;
  } finally {
    cleanupTemporaryAnswersFile(answersFilePath);
    cleanupSnapshot(snapshot);
  }

  return {
    ok: true,
    code: 0,
    message: "Template update completed",
    details: { profileId: config.profile.id, configWritten: Boolean(profileId) }
  };
}
