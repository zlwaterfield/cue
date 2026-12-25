const path = require('node:path')
const { getDefaultConfig } = require('expo/metro-config')

const projectRoot = __dirname
// The Mac app and the iPhone app share their data model, storage, sync and editing
// operations: the `core` folder at the repository root, and the React hooks over it in
// `core-react`.
const shared = {
  '@shared/': path.resolve(projectRoot, '../../core'),
  '@shared-react/': path.resolve(projectRoot, '../../core-react')
}
const folders = Object.values(shared)

const config = getDefaultConfig(projectRoot)
config.watchFolders = [...(config.watchFolders ?? []), ...folders]

const defaultResolve = config.resolver.resolveRequest
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const resolve = defaultResolve ?? context.resolveRequest
  for (const [alias, folder] of Object.entries(shared)) {
    if (moduleName.startsWith(alias)) return resolve(context, path.join(folder, moduleName.slice(alias.length)), platform)
  }
  // Packages imported by shared code (react, fractional-indexing, @supabase/supabase-js) come
  // from this app's node_modules, never from the Mac app's.
  if (folders.some((folder) => context.originModulePath.startsWith(folder + path.sep)) && !moduleName.startsWith('.')) {
    return resolve({ ...context, originModulePath: path.join(projectRoot, 'index.ts') }, moduleName, platform)
  }
  return resolve(context, moduleName, platform)
}

module.exports = config
