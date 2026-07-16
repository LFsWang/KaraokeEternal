// folder levels of a media file's relPath, outermost first (excludes the
// filename itself). split on both separators; rows scanned before relPath
// normalization may still contain backslashes
export function getRelPathFolders (relPath: string): string[] {
  return relPath.split(/[\\/]/).slice(0, -1).filter(Boolean)
}
