import * as acorn from "acorn";

const ALLOWED_GLOBALS = new Set([
  // JS built-ins & keywords
  "undefined", "NaN", "Infinity", "globalThis",
  "Object", "Function", "Array", "Number", "String", "Boolean", "Symbol", "BigInt",
  "Math", "Date", "RegExp", "Error", "TypeError", "RangeError", "SyntaxError", "ReferenceError",
  "JSON", "Map", "Set", "WeakMap", "WeakSet", "Promise", "Intl", "Reflect", "Proxy",
  "ArrayBuffer", "SharedArrayBuffer", "DataView",
  "Int8Array", "Uint8Array", "Uint8ClampedArray", "Int16Array", "Uint16Array",
  "Int32Array", "Uint32Array", "Float32Array", "Float64Array", "BigInt64Array", "BigUint64Array",
  "parseInt", "parseFloat", "isNaN", "isFinite",
  "encodeURIComponent", "decodeURIComponent", "encodeURI", "decodeURI",
  "atob", "btoa", "structuredClone", "console", "performance",
  "setTimeout", "clearTimeout", "setInterval", "clearInterval",
  "requestAnimationFrame", "cancelAnimationFrame", "queueMicrotask",

  // Browser / DOM / SVG globals
  "window", "self", "document", "navigator", "location", "history", "screen",
  "devicePixelRatio", "innerWidth", "innerHeight", "outerWidth", "outerHeight",
  "getComputedStyle", "matchMedia",
  "Element", "HTMLElement", "SVGElement", "SVGPathElement", "SVGSVGElement",
  "Node", "NodeList", "HTMLCollection", "DOMParser", "XMLSerializer",
  "Event", "CustomEvent", "CSS", "URL", "URLSearchParams",
  "Path2D", "CanvasRenderingContext2D", "Image",
  "TextEncoder", "TextDecoder",
  "IntersectionObserver", "ResizeObserver", "MutationObserver", "AbortController", "crypto",

  // Host & GSAP globals provided by modal/renderer.py
  "__timelines",
  "gsap", "TimelineMax", "TimelineLite", "TweenMax", "TweenLite",
  "Power0", "Power1", "Power2", "Power3", "Power4", "Linear",
  "Back", "Elastic", "Bounce", "RoughEase", "SlowMo", "SteppedEase",
  "Circ", "Expo", "Sine", "Quad", "Cubic", "Quart", "Quint", "Strong",
]);

function collectPatternNames(pattern, out) {
  if (!pattern) return;
  switch (pattern.type) {
    case "Identifier":
      out.push(pattern.name);
      break;
    case "ObjectPattern":
      for (const prop of pattern.properties) {
        if (prop.type === "RestElement") collectPatternNames(prop.argument, out);
        else collectPatternNames(prop.value, out);
      }
      break;
    case "ArrayPattern":
      for (const elem of pattern.elements) {
        if (elem) collectPatternNames(elem, out);
      }
      break;
    case "RestElement":
      collectPatternNames(pattern.argument, out);
      break;
    case "AssignmentPattern":
      collectPatternNames(pattern.left, out);
      break;
    default:
      break;
  }
}

function createScope(type, parent) {
  return { type, parent, bindings: new Set() };
}

function nearestVarScope(scope) {
  let current = scope;
  while (current && current.type !== "function" && current.type !== "program") {
    current = current.parent;
  }
  return current || scope;
}

function isDeclared(scope, name) {
  let current = scope;
  while (current) {
    if (current.bindings.has(name)) return true;
    current = current.parent;
  }
  return false;
}

function hoistDeclarations(node, varScope, blockScope) {
  if (!node || typeof node !== "object") return;
  switch (node.type) {
    case "FunctionDeclaration":
      if (node.id?.name) varScope.bindings.add(node.id.name);
      return;
    case "VariableDeclaration": {
      const target = node.kind === "var" ? varScope : blockScope;
      for (const decl of node.declarations) {
        const names = [];
        collectPatternNames(decl.id, names);
        for (const name of names) target.bindings.add(name);
      }
      return;
    }
    case "ClassDeclaration":
      if (node.id?.name) blockScope.bindings.add(node.id.name);
      return;
    case "BlockStatement":
    case "FunctionExpression":
    case "ArrowFunctionExpression":
    case "ClassExpression":
      return;
    case "ForStatement":
      hoistDeclarations(node.init, varScope, blockScope);
      return;
    case "ForInStatement":
    case "ForOfStatement":
      hoistDeclarations(node.left, varScope, blockScope);
      return;
    case "IfStatement":
      hoistDeclarations(node.consequent, varScope, blockScope);
      hoistDeclarations(node.alternate, varScope, blockScope);
      return;
    case "WhileStatement":
    case "DoWhileStatement":
    case "LabeledStatement":
      hoistDeclarations(node.body, varScope, blockScope);
      return;
    case "SwitchStatement":
      for (const c of node.cases) {
        for (const stmt of c.consequent) hoistDeclarations(stmt, varScope, blockScope);
      }
      return;
    case "TryStatement":
      hoistDeclarations(node.block, varScope, blockScope);
      if (node.handler) hoistDeclarations(node.handler.body, varScope, blockScope);
      if (node.finalizer) hoistDeclarations(node.finalizer, varScope, blockScope);
      return;
    default:
      return;
  }
}

function hoistVarThroughBlocks(node, varScope) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) hoistVarThroughBlocks(item, varScope);
    return;
  }
  switch (node.type) {
    case "FunctionDeclaration":
    case "FunctionExpression":
    case "ArrowFunctionExpression":
    case "ClassDeclaration":
    case "ClassExpression":
      return;
    case "VariableDeclaration":
      if (node.kind === "var") {
        for (const decl of node.declarations) {
          const names = [];
          collectPatternNames(decl.id, names);
          for (const name of names) varScope.bindings.add(name);
        }
      }
      return;
    default:
      for (const key of Object.keys(node)) {
        if (key === "loc" || key === "start" || key === "end") continue;
        const value = node[key];
        if (value && typeof value === "object") hoistVarThroughBlocks(value, varScope);
      }
  }
}

function findUndeclaredIdentifiers(ast) {
  const undeclared = [];
  const rootScope = createScope("program", null);
  for (const stmt of ast.body) {
    hoistDeclarations(stmt, rootScope, rootScope);
    hoistVarThroughBlocks(stmt, rootScope);
  }

  function visitPatternDefaults(pattern, scope) {
    if (!pattern) return;
    switch (pattern.type) {
      case "ObjectPattern":
        for (const prop of pattern.properties) {
          if (prop.type === "RestElement") visitPatternDefaults(prop.argument, scope);
          else {
            if (prop.computed) visit(prop.key, scope);
            visitPatternDefaults(prop.value, scope);
          }
        }
        break;
      case "ArrayPattern":
        for (const elem of pattern.elements) {
          if (elem) visitPatternDefaults(elem, scope);
        }
        break;
      case "RestElement":
        visitPatternDefaults(pattern.argument, scope);
        break;
      case "AssignmentPattern":
        visitPatternDefaults(pattern.left, scope);
        visit(pattern.right, scope);
        break;
      default:
        break;
    }
  }

  function visit(node, scope) {
    if (!node || typeof node !== "object") return;

    switch (node.type) {
      case "Identifier": {
        if (!ALLOWED_GLOBALS.has(node.name) && !isDeclared(scope, node.name)) {
          undeclared.push({
            name: node.name,
            line: node.loc?.start?.line ?? null,
            column: node.loc?.start?.column != null ? node.loc.start.column + 1 : null,
          });
        }
        return;
      }
      case "BlockStatement": {
        const blockScope = createScope("block", scope);
        const varScope = nearestVarScope(blockScope);
        for (const stmt of node.body) hoistDeclarations(stmt, varScope, blockScope);
        for (const stmt of node.body) visit(stmt, blockScope);
        return;
      }
      case "FunctionDeclaration":
      case "FunctionExpression":
      case "ArrowFunctionExpression": {
        const fnScope = createScope("function", scope);
        if (node.type !== "ArrowFunctionExpression") {
          fnScope.bindings.add("arguments");
        }
        if (node.type === "FunctionExpression" && node.id?.name) {
          fnScope.bindings.add(node.id.name);
        }
        for (const param of node.params) {
          const names = [];
          collectPatternNames(param, names);
          for (const name of names) fnScope.bindings.add(name);
          visitPatternDefaults(param, fnScope);
        }
        if (node.body.type === "BlockStatement") {
          for (const stmt of node.body.body) {
            hoistDeclarations(stmt, fnScope, fnScope);
            hoistVarThroughBlocks(stmt, fnScope);
          }
          for (const stmt of node.body.body) visit(stmt, fnScope);
        } else {
          visit(node.body, fnScope);
        }
        return;
      }
      case "ClassDeclaration":
      case "ClassExpression": {
        const classScope = createScope("block", scope);
        if (node.id?.name) classScope.bindings.add(node.id.name);
        if (node.superClass) visit(node.superClass, scope);
        for (const item of node.body.body) visit(item, classScope);
        return;
      }
      case "MethodDefinition":
      case "PropertyDefinition":
        if (node.computed) visit(node.key, scope);
        if (node.value) visit(node.value, scope);
        return;
      case "StaticBlock": {
        const staticScope = createScope("function", scope);
        for (const stmt of node.body) {
          hoistDeclarations(stmt, staticScope, staticScope);
          hoistVarThroughBlocks(stmt, staticScope);
        }
        for (const stmt of node.body) visit(stmt, staticScope);
        return;
      }
      case "ForStatement": {
        const loopScope = createScope("block", scope);
        if (node.init) {
          hoistDeclarations(node.init, nearestVarScope(loopScope), loopScope);
          visit(node.init, loopScope);
        }
        if (node.test) visit(node.test, loopScope);
        if (node.update) visit(node.update, loopScope);
        visit(node.body, loopScope);
        return;
      }
      case "ForInStatement":
      case "ForOfStatement": {
        const loopScope = createScope("block", scope);
        hoistDeclarations(node.left, nearestVarScope(loopScope), loopScope);
        if (node.left.type === "VariableDeclaration") {
          for (const decl of node.left.declarations) visitPatternDefaults(decl.id, loopScope);
        } else {
          visit(node.left, loopScope);
        }
        visit(node.right, loopScope);
        visit(node.body, loopScope);
        return;
      }
      case "SwitchStatement": {
        visit(node.discriminant, scope);
        const switchScope = createScope("block", scope);
        const varScope = nearestVarScope(switchScope);
        for (const c of node.cases) {
          for (const stmt of c.consequent) hoistDeclarations(stmt, varScope, switchScope);
        }
        for (const c of node.cases) {
          if (c.test) visit(c.test, switchScope);
          for (const stmt of c.consequent) visit(stmt, switchScope);
        }
        return;
      }
      case "CatchClause": {
        const catchScope = createScope("block", scope);
        if (node.param) {
          const names = [];
          collectPatternNames(node.param, names);
          for (const name of names) catchScope.bindings.add(name);
          visitPatternDefaults(node.param, catchScope);
        }
        const varScope = nearestVarScope(catchScope);
        for (const stmt of node.body.body) hoistDeclarations(stmt, varScope, catchScope);
        for (const stmt of node.body.body) visit(stmt, catchScope);
        return;
      }
      case "VariableDeclaration":
        for (const decl of node.declarations) {
          visitPatternDefaults(decl.id, scope);
          if (decl.init) visit(decl.init, scope);
        }
        return;
      case "MemberExpression":
        visit(node.object, scope);
        if (node.computed) visit(node.property, scope);
        return;
      case "Property":
        if (node.computed) visit(node.key, scope);
        visit(node.value, scope);
        return;
      case "ObjectPattern":
        visitPatternDefaults(node, scope);
        return;
      case "UnaryExpression":
        if (node.operator === "typeof" && node.argument?.type === "Identifier") return;
        visit(node.argument, scope);
        return;
      case "LabeledStatement":
        visit(node.body, scope);
        return;
      case "BreakStatement":
      case "ContinueStatement":
      case "MetaProperty":
      case "ThisExpression":
      case "Super":
      case "Literal":
        return;
      default:
        for (const key of Object.keys(node)) {
          if (key === "loc" || key === "start" || key === "end") continue;
          const value = node[key];
          if (Array.isArray(value)) {
            for (const item of value) visit(item, scope);
          } else if (value && typeof value === "object" && typeof value.type === "string") {
            visit(value, scope);
          }
        }
    }
  }

  for (const stmt of ast.body) visit(stmt, rootScope);
  return undeclared;
}

export function validateSceneCode(code, sceneId = null) {
  const required = ["html", "css", "javascript", "designNotes"];
  if (!code || typeof code !== "object" || Array.isArray(code)
    || required.some(field => typeof code[field] !== "string" || !code[field].trim())) {
    return {
      ok: false,
      error: "Scene code must include non-empty html, css, javascript, and designNotes strings.",
    };
  }

  if (/<\/style\b/i.test(code.css)) {
    return { ok: false, error: "Scene CSS must not contain a closing </style> tag." };
  }
  if (/<\/script\b/i.test(code.javascript)) {
    return { ok: false, error: "Scene JavaScript must not contain a closing </script> tag." };
  }

  let ast;
  try {
    ast = acorn.parse(code.javascript, {
      ecmaVersion: "latest",
      sourceType: "script",
      locations: true,
    });
  } catch (error) {
    return {
      ok: false,
      error: `JavaScript syntax error: ${error.message}`,
    };
  }

  if (!code.javascript.includes("__timelines")) {
    return {
      ok: false,
      error: `Scene JavaScript must register its GSAP timeline on window.__timelines${sceneId ? `["${sceneId}"]` : ""}.`,
    };
  }
  if (sceneId && !code.javascript.includes(sceneId)) {
    return {
      ok: false,
      error: `Scene JavaScript must register its timeline under window.__timelines["${sceneId}"].`,
    };
  }

  const undeclared = findUndeclaredIdentifiers(ast);
  if (undeclared.length) {
    const first = undeclared[0];
    const where = first.line ? ` (line ${first.line}, column ${first.column})` : "";
    return {
      ok: false,
      error: `JavaScript references undeclared identifier "${first.name}"${where}.`,
    };
  }

  return { ok: true };
}
