/*
 * Which source files end up in the own-computer package, and what they
 * contain: everything the server's entry (server/local/entry.ts) or the
 * app's entry (src/main.tsx) imports, directly or through other files.
 * A type-only import brings no code and is not followed. Nor is an import
 * behind `import.meta.env.DEV`: the production build drops that code, which
 * holds the development server's preview pages.
 *
 * Read by the guard tests (server/local/safety-rules.test.ts), which hold
 * the package to its safety rules. The files are parsed, not searched as
 * text, so a word in a comment is never mistaken for code.
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, relative, resolve, sep } from 'node:path'
import ts from 'typescript'

export const SERVER_ENTRY = 'server/local/entry.ts'
export const BROWSER_ENTRY = 'src/main.tsx'

export interface ShippedFile {
  /** Path from the repository root, with forward slashes. */
  path: string
  source: ts.SourceFile
  /** Packages and Node modules this file imports code from, e.g. `node:fs`. */
  modules: string[]
  /** `import('…')` whose address is not a plain string. */
  computedImports: number
}

const ENDINGS = ['', '.ts', '.tsx', '.mts', '.json', '/index.ts', '/index.tsx']

function fileFor(from: string, specifier: string): string | null {
  const base = resolve(dirname(from), specifier)
  for (const ending of ENDINGS) {
    const candidate = base + ending
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate
  }
  return null
}

/** Every node of a file, depth first. */
export function nodesOf(source: ts.SourceFile): ts.Node[] {
  const nodes: ts.Node[] = []
  const visit = (node: ts.Node) => {
    nodes.push(node)
    ts.forEachChild(node, visit)
  }
  visit(source)
  return nodes
}

/** `import.meta.env.DEV`, alone or first in a chain of `&&`: false in the package. */
function developmentOnly(condition: ts.Expression): boolean {
  if (
    ts.isBinaryExpression(condition) &&
    condition.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
  )
    return developmentOnly(condition.left)
  return condition.getText().replace(/\s+/g, '') === 'import.meta.env.DEV'
}

/** Inside code that only the development server runs. */
function inDevelopmentCode(node: ts.Node): boolean {
  for (
    let child = node, parent = node.parent;
    parent;
    child = parent, parent = parent.parent
  ) {
    if (
      ts.isIfStatement(parent) &&
      parent.thenStatement === child &&
      developmentOnly(parent.expression)
    )
      return true
    if (
      ts.isConditionalExpression(parent) &&
      parent.whenTrue === child &&
      developmentOnly(parent.condition)
    )
      return true
    if (
      ts.isBinaryExpression(parent) &&
      parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken &&
      parent.right === child &&
      developmentOnly(parent.left)
    )
      return true
  }
  return false
}

function importsOf(source: ts.SourceFile) {
  const specifiers: string[] = []
  let computed = 0
  for (const node of nodesOf(source)) {
    if (inDevelopmentCode(node)) continue
    if (ts.isImportDeclaration(node)) {
      if (node.importClause?.isTypeOnly) continue
      if (ts.isStringLiteral(node.moduleSpecifier))
        specifiers.push(node.moduleSpecifier.text)
    } else if (ts.isExportDeclaration(node)) {
      if (node.isTypeOnly || !node.moduleSpecifier) continue
      if (ts.isStringLiteral(node.moduleSpecifier))
        specifiers.push(node.moduleSpecifier.text)
    } else if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) &&
          node.expression.text === 'require'))
    ) {
      const [first] = node.arguments
      if (first && ts.isStringLiteralLike(first)) specifiers.push(first.text)
      else computed += 1
    }
  }
  return { specifiers, computed }
}

const cache = new Map<string, ShippedFile[]>()

/** The files reachable from an entry, sorted by path. */
export function shippedFiles(root: string, entry: string): ShippedFile[] {
  const key = `${root}\n${entry}`
  const known = cache.get(key)
  if (known) return known
  const files = new Map<string, ShippedFile>()
  const waiting = [resolve(root, entry)]
  while (waiting.length) {
    const file = waiting.pop()!
    if (files.has(file)) continue
    const path = relative(root, file).split(sep).join('/')
    if (!/\.(?:ts|tsx|mts)$/.test(file)) {
      // Data files (JSON) and style sheets bring no program code.
      continue
    }
    const source = ts.createSourceFile(
      path,
      readFileSync(file, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
      file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    )
    const { specifiers, computed } = importsOf(source)
    const modules = new Set<string>()
    for (const specifier of specifiers) {
      if (!specifier.startsWith('.')) {
        modules.add(specifier)
        continue
      }
      const target = fileFor(file, specifier.replace(/\?.*$/, ''))
      if (target) waiting.push(target)
    }
    files.set(file, {
      path,
      source,
      modules: [...modules].sort(),
      computedImports: computed,
    })
  }
  const list = [...files.values()].sort((a, b) => a.path.localeCompare(b.path))
  cache.set(key, list)
  return list
}

/** The pieces of text a file's code holds: strings, templates and page text. */
export function textsOf(source: ts.SourceFile): string[] {
  const texts: string[] = []
  for (const node of nodesOf(source)) {
    if (
      ts.isStringLiteralLike(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node) ||
      ts.isJsxText(node)
    )
      texts.push(node.text)
    else if (ts.isRegularExpressionLiteral(node)) texts.push(node.text)
  }
  return texts
}

/**
 * Calls of a named function or method, such as `setInterval` or
 * `localStorage.setItem`: how many a file's code makes.
 */
export function callsOf(source: ts.SourceFile, name: string): ts.Node[] {
  const [object, method] = name.includes('.') ? name.split('.') : ['', name]
  return nodesOf(source).filter((node) => {
    if (!ts.isCallExpression(node) && !ts.isNewExpression(node)) return false
    const callee = node.expression
    if (!object)
      return (
        (ts.isIdentifier(callee) && callee.text === method) ||
        // window.setInterval, globalThis.fetch
        (ts.isPropertyAccessExpression(callee) &&
          callee.name.text === method &&
          ts.isIdentifier(callee.expression) &&
          ['window', 'globalThis', 'self'].includes(callee.expression.text))
      )
    if (!ts.isPropertyAccessExpression(callee) || callee.name.text !== method)
      return false
    const target = callee.expression
    return (
      (ts.isIdentifier(target) && target.text === object) ||
      (ts.isPropertyAccessExpression(target) && target.name.text === object)
    )
  })
}

/** What a file imports from one module: the names, or `*` for all of it. */
export function namesFrom(source: ts.SourceFile, module: string): string[] {
  const names: string[] = []
  for (const node of source.statements) {
    if (
      !ts.isImportDeclaration(node) ||
      !ts.isStringLiteral(node.moduleSpecifier) ||
      node.moduleSpecifier.text !== module ||
      node.importClause?.isTypeOnly
    )
      continue
    const clause = node.importClause
    if (!clause) {
      names.push('*')
      continue
    }
    if (clause.name) names.push('default')
    const bindings = clause.namedBindings
    if (bindings && ts.isNamespaceImport(bindings)) names.push('*')
    if (bindings && ts.isNamedImports(bindings))
      for (const element of bindings.elements)
        if (!element.isTypeOnly)
          names.push((element.propertyName ?? element.name).text)
  }
  return names
}
