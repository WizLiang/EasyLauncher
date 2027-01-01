'use strict';

// Narrow reader for AVM2 46.16 activity classes. Only append constants;
// existing indices and the interior of each method stay unchanged.
function ensure(ok) {
  if (!ok) throw Error('不支持的活动代码结构');
}

function index(value) {
  ensure(Number.isInteger(value) && value >= 0 && value < 0x40000000);
  const bytes = [];
  while (value >= 128) {
    bytes.push(128 | (value & 127));
    value >>>= 7;
  }
  return Buffer.from([...bytes, value]);
}

function cleanupPrefix(invoke, report, handlers) {
  // Both paths restore the original empty operand stack and scope depth.
  // AVM2 exception dispatch already unwinds scopes and pushes the error.
  const scope = Buffer.from([0xd0,0x30]);
  const discard = Buffer.from([0x29]);
  function leave(distance) {
    ensure(distance<128);
    return Buffer.from([0x1d,0x10,distance,0,0]); // popscope, jump to native code
  }
  const diagnostic = Buffer.concat([discard,scope,report,leave(1),discard]);
  const attempt = Buffer.concat([scope,invoke,leave(diagnostic.length)]);
  const prefix = Buffer.concat([attempt,diagnostic]);
  const shift = prefix.length;
  const rows = handlers.map(h=>[h.from+shift,h.to+shift,h.target+shift,h.type,h.name]);
  // Logging is optional too. A missing ExternalInterface cannot stop destroy.
  const start = attempt.length + discard.length + scope.length;
  rows.push([scope.length,scope.length+invoke.length,attempt.length,0,0],
    [start,start+report.length,shift-1,0,0]);
  return {prefix,table:Buffer.concat([index(rows.length),...rows.flat().map(index)])};
}

function guardBranch(mode){
  // AVM2 iffalse (0x12) resumes the original instructions on false.
  // True rejects the mail (pushfalse, returnvalue) or skips the void action.
  return Buffer.from(mode==='mail'?[0x12,2,0,0,0x27,0x48]:[0x12,1,0,0,0x47]);
}

function activityClasses(data, owners, mailFilter=false) {
  let pos = data.indexOf(0, 4) + 1;
  ensure(pos > 4 && data.readUInt32LE(pos) === 0x002e0010);
  pos += 4;
  function skip(n) {
    pos += n;
    ensure(pos <= data.length);
  }
  function byte() {
    ensure(pos < data.length);
    return data[pos++];
  }
  function number(max = 0x3fffffff) {
    let n = 0;
    for (let factor = 1; factor <= 0x10000000; factor *= 128) {
      const part = byte();
      n += factor * (part & 127);
      if (part < 128) { ensure(n <= max); return n; }
    }
    throw Error('活动索引过长');
  }
  function count() { return number(Math.min(data.length - pos, 200000)); }
  function list(n, read) {
    const values = [];
    for (let i = 0; i < n; i++) values.push(read());
    return values;
  }
  function pool(read) {
    const at = pos;
    const size = count();
    const first = pos;
    const values = [null, ...list(size - 1, read)];
    const end = pos;
    const appended = [];
    return { values, append(bytes) {
      appended.push(bytes);
      return values.length + appended.length - 1;
    }, edit() {
      return { at, end, bytes: Buffer.concat([index(values.length + appended.length), data.subarray(first, end), ...appended]) };
    }};
  }
  for (let table = 0; table < 2; table++) {
    for (let i = count(); i > 1; i--) number(0xffffffff);
  }
  skip(8 * Math.max(0, count() - 1));
  const strings = pool(() => {
    const len = number();
    skip(len);
    return data.toString('utf8', pos - len, pos);
  });
  const namespaces = pool(() => ({ kind: byte(), name: strings.values[number()] }));
  for (let n = count(); n > 1; n--) for (let m = count(); m; m--) number();
  const names = pool(() => {
    const kind = byte();
    switch (kind) {
      case 7: case 13: return { kind, ns: namespaces.values[number()], name: strings.values[number()] };
      case 27: return {kind,nsSet:number()}; // MultinameL: index supplied on the stack
      case 15: case 16: case 28: number(); break;
      case 17: case 18: break;
      case 9: case 14: number(); number(); break;
      case 29: return { kind, base: number(), params: list(count(), number) };
      default: throw Error('未知活动名称类型');
    }
    return null;
  });
  function type(id) {
    const entry = names.values[id];
    if (entry?.kind === 29 && entry.params.length === 1) {
      const base = names.values[entry.base]?.name;
      const item = names.values[entry.params[0]]?.name;
      if (base === 'Vector' && (item === 'CylinderView' || item === 'NinjaJigsawItem')) return 'Vector<'+item+'>';
    }
    return entry?.name;
  }
  const signatures = list(count(), () => {
    const n = count();
    const signature = list(n + 1, () => type(number()));
    number();
    const flags = byte();
    if (flags & 8) for (let i = count(); i; i--) { number(); byte(); }
    if (flags & 128) for (let i = 0; i < n; i++) number();
    return signature;
  });
  for (let i = count(); i; i--) {
    number();
    for (let j = count() * 2; j; j--) number();
  }
  function traits(fields) {
    for (let n = count(); n; n--) {
      const id = number(), flags = byte(), kind = flags & 15;
      number(); // slot or dispatch id
      const value = number();
      if (kind === 0 || kind === 6) {
        if (number()) byte();
      } else ensure(kind >= 1 && kind <= 5);
      if (flags & 64) for (let i = count(); i; i--) number();
      const name = names.values[id];
      if (fields && name?.kind === 7) {
        fields.set(name.name, fields.has(name.name) ? null : {id, kind, value, type: type(value)});
      }
    }
  }
  const classes = new Map();
  const panelStatics = new Map();
  let panelIndex = -1, merchantIndex = -1;
  const merchantStatics = new Map();
  const total = count();
  for (let i = 0; i < total; i++) {
    const name = names.values[number()];
    number();
    if (byte() & 8) number();
    for (let j = count(); j; j--) number();
    const initializer = number();
    const path = name?.ns?.name + '.' + name?.name;
    if (name?.kind === 7 && name.ns?.kind === 22 && owners.has(path)) {
      ensure(!classes.has(path));
      if (path === '.EasyMissionCards') merchantIndex = i;
      if (path === '.EasyBattleUnitDetails') panelIndex = i;
      classes.set(path, new Map([['$init', {kind:1, value:initializer}]]));
    }
    traits(classes.get(path));
  }
  if (!classes.size) return null;
  for (let i = 0; i < total; i++) { number(); traits(i === panelIndex ? panelStatics : i === merchantIndex ? merchantStatics : null); }
  const conditions = panelStatics.get('conditions');
  const panelMethod = conditions?.kind === 1 ? conditions.value : -1;
  for (let i = count(); i; i--) { number(); traits(); }
  const methods = new Map(), guardedMethods = new Map();
  for (let i = count(); i; i--) {
    const method = number(), at = pos, stack = number(), rest = pos;
    const locals = number();
    number(); number();
    const lengthAt = pos, length = number();
    skip(length);
    const end = pos;
    const exceptions = count();
    const handlers = [];
    for (let j=0;j<exceptions;j++) {
      const from=number(), to=number(), target=number(), type=number(), name=number();
      ensure(from<to && to<=length && target<length);
      handlers.push({from,to,target,type,name});
    }
    const exceptionEnd = pos;
    traits();
    const code = data.subarray(end - length, end);
    const returnsValue = (mailFilter && method === 3) || method === panelMethod;
    if (code.length >= 3 && code[0] === 0xd0 && code[1] === 0x30 &&
        (code[length-1] === 0x47 || (returnsValue && code[length-1] === 0x48))) {
      ensure(!methods.has(method) && !guardedMethods.has(method));
      const table = exceptions ? guardedMethods : methods;
      table.set(method, {at, stack, rest, lengthAt, end, exceptionEnd, code, locals, handlers, signature: signatures[method]});
    }
  }
  ensure(pos === data.length);

  function assemble(calls) {
    const edits = [];
    // Flash resolves the battle helpers in the explicit empty package.
    // Index zero is a reserved pool entry and breaks getlex on PPAPI 32.
    const explicitPackage = calls.some(c=>c.guard || c.helper==='EasyBattleEffectCleanup' ||
      c.helper==='EasyBattleUnitDetails' || c.helper==='EasyBattleStatus' || c.helper==='EasyCarnivalOdds' ||
      c.helper==='EasyJigsaw' || c.helper==='EasyMissionCards' || c.helper==='EasyMissionMerchant');
    function literal(value) {
      const bytes = Buffer.from(value);
      return strings.append(Buffer.concat([index(bytes.length),bytes]));
    }
    const packageName = explicitPackage ? literal('') : 0;
    const publicNS = namespaces.append(Buffer.concat([index(22),index(packageName)]));
    const references = new Map();
    function ref(text) {
      if (!references.has(text)) {
        const name = strings.append(Buffer.concat([index(text.length), Buffer.from(text)]));
        references.set(text, index(names.append(Buffer.concat([Buffer.from([7]), index(publicNS), index(name)]))));
      }
      return references.get(text);
    }
    for (const {body, helper, action, fields, before, registers, consumeFull, optionalCleanup, guard, afterInit} of calls) {
      const args = fields.map((id,i) => {
        const local = registers?.[i] ?? 0;
        ensure(Number.isInteger(local) && local >= 0 && local < body.locals && local <= 3);
        return id ? Buffer.concat([Buffer.from([0xd0+local,0x66]),index(id)]) : Buffer.from([0xd0+local]);
      });
      // Only replace the display method's argument. The battle model keeps
      // its original array, including subsequent updates to its entries.
      const group = helper === 'EasyBattleStatus';
      if (group) ensure(action === 'group' && before && !guard && body === methods.get(panelMethod) &&
        body.signature.join() === 'String,Array' && fields.length === 1 && fields[0] === 0 && registers?.[0] === 1);
      const invoke = Buffer.concat([Buffer.from([0x60]),ref(helper), ...args,
        Buffer.from([guard||group?0x46:0x4f]),ref(action),index(fields.length),
        ...(group?[Buffer.from([0xd5])]:[]), // setlocal1
        // A true guard skips this action. False resumes the original method.
        ...(guard?[guardBranch(guard)]:[])]);
      const { at, end, stack, rest, lengthAt, code } = body;
      if (body.handlers.length && mailFilter) {
        // EasyMailAssist.sync protects its own update block. Insert after the
        // scope prologue and keep every range relative to the original code.
        ensure(before && helper === 'EasyMailFilter' && action === 'update');
        const n = invoke.length;
        const rows = body.handlers.map(({from,to,target,type,name}) => {
          ensure(from >= 2 && target >= 2);
          return [from+n,to+n,target+n,type,name];
        });
        edits.push({at,end:body.exceptionEnd,bytes:Buffer.concat([index(Math.max(stack,fields.length+1)),
          data.subarray(rest,lengthAt),index(code.length+n),code.subarray(0,2),invoke,code.subarray(2),
          index(rows.length),...rows.flat().map(index)])});
        continue;
      }
      if (optionalCleanup) {
        ensure(before && helper==='EasyBattleEffectCleanup' && action==='releaseOptimizedEffects');
        // Keep the entire native body together, including its scope prologue.
        // Append our handlers last so native newcatch indices stay unchanged.
        const external = namespaces.append(Buffer.concat([index(22),index(literal('flash.external'))]));
        const api = names.append(Buffer.concat([index(7),index(external),index(literal('ExternalInterface'))]));
        const report = Buffer.concat([index(0x60),index(api),
          index(0x2c),index(literal('console.warn')),
          index(0x2c),index(literal('EasyLauncher:effect-cleanup-failed')),
          index(0x4f),ref('call'),index(2)]);
        const {prefix,table} = cleanupPrefix(invoke,report,body.handlers);
        edits.push({at,end:body.exceptionEnd,bytes:Buffer.concat([index(Math.max(stack,3)),
          data.subarray(rest,lengthAt),index(code.length+prefix.length),prefix,code,table])});
        continue;
      }
      ensure(!body.handlers.length);
      if (consumeFull) {
        // Keep the entire original control flow between the full-list guard
        // and the normal reply callback. The first two bytes establish scope.
        ensure(helper === 'EasyMissionCards' && action === 'reply' && !before &&
          fields.length === 1 && fields[0] === 0 && registers[0] === 1 &&
          body.signature.join() === 'void,SocketProtocol');
        const prefix = Buffer.concat([Buffer.from([0x60]),ref(helper),args[0],
          Buffer.from([0x46]),ref('consumeFull'),index(1),guardBranch('void')]);
        edits.push({at,end,bytes:Buffer.concat([index(Math.max(stack,2)),data.subarray(rest,lengthAt),
          index(code.length+prefix.length+invoke.length),code.subarray(0,2),prefix,
          code.subarray(2,-1),invoke,code.subarray(-1)])});
        continue;
      }
      // Only after a verified straight-line local initializer, before any branches.
      if (afterInit !== undefined) ensure(helper === 'EasyJigsaw' && Number.isInteger(afterInit) &&
        afterInit > 2 && afterInit < code.length && (action === 'bind' || action === 'prepare'));
      const split = afterInit ?? (before ? 2 : code.length - 1);
      edits.push({at,end,bytes:Buffer.concat([index(Math.max(stack, fields.length+1)),
        data.subarray(rest,lengthAt),index(code.length+invoke.length),
        code.subarray(0,split),invoke,code.subarray(split)])});
    }
    const parts = [];
    let cursor = 0;
    for (const change of [strings.edit(), namespaces.edit(), names.edit(), ...edits.sort((a,b)=>a.at-b.at)]) {
      ensure(change.at >= cursor);
      parts.push(data.subarray(cursor, change.at),change.bytes);
      cursor = change.end;
    }
    return Buffer.concat([...parts,data.subarray(cursor)]);
  }
  return {classes,methods,guardedMethods,signatures,merchantStatics,assemble,conditions:methods.get(panelMethod),names:names.values,strings:strings.values};
}

module.exports = { activityClasses, guardBranch, u30:index };
