/*
 * Every field a stored shape can hold, read from its TypeScript type: the
 * type's own fields and, through them, the fields of everything inside it.
 * `StoredData.users[].dashboards[].name` is one such field.
 *
 * Read by the guard tests (server/local/safety-rules.test.ts): what Steerloom
 * may keep on disk is a reviewed list, and a field added to one of these
 * types fails the tests until it is added to that list.
 */
import { resolve } from 'node:path'
import ts from 'typescript'

export function storedFields(
  root: string,
  shapes: ReadonlyArray<readonly [file: string, type: string]>,
): string[] {
  const files = [...new Set(shapes.map(([file]) => resolve(root, file)))]
  const program = ts.createProgram(files, {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    types: [],
  })
  const checker = program.getTypeChecker()
  const fields = new Set<string>()

  const walk = (type: ts.Type, path: string, seen: ts.Type[]) => {
    if (seen.includes(type)) return
    if (type.isUnion() || type.isIntersection()) {
      for (const member of type.types) walk(member, path, seen)
      return
    }
    if (checker.isArrayType(type) || checker.isTupleType(type)) {
      for (const element of checker.getTypeArguments(type as ts.TypeReference))
        walk(element, `${path}[]`, [...seen, type])
      return
    }
    if (!(type.flags & ts.TypeFlags.Object)) return
    // A map with free keys: its values are walked under `*`.
    for (const index of checker.getIndexInfosOfType(type)) {
      fields.add(`${path}.*`)
      walk(index.type, `${path}.*`, [...seen, type])
    }
    for (const property of checker.getPropertiesOfType(type)) {
      const declaration =
        property.valueDeclaration ?? property.declarations?.[0]
      if (!declaration) continue
      // The methods of a built-in object (a Date, a Buffer) are not fields.
      if (declaration.getSourceFile().isDeclarationFile) return
      const next = `${path}.${property.name}`
      fields.add(next)
      walk(checker.getTypeOfSymbolAtLocation(property, declaration), next, [
        ...seen,
        type,
      ])
    }
  }

  for (const [file, name] of shapes) {
    const source = program.getSourceFile(resolve(root, file))
    const declared = source?.statements.find(
      (node) =>
        (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) &&
        node.name.text === name,
    )
    if (!declared) throw new Error(`No type ${name} in ${file}.`)
    walk(checker.getTypeAtLocation(declared), name, [])
  }
  return [...fields].sort()
}
