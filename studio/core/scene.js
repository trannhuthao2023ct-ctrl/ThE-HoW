/**
 * THE HOW Studio — scene graph core.
 * Pure data layer: no DOM, WebGL, or browser storage dependencies.
 * @typedef {{id:string,name:string,parent:string|null,components:Record<string,unknown>}} SceneEntity
 */
const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));

export function createScene(serialized = null) {
  let state = serialized
    ? (typeof serialized === "string" ? JSON.parse(serialized) : clone(serialized))
    : { version: 1, next: 1, entities: {} };
  if (!state || state.version !== 1 || !state.entities || typeof state.entities !== "object") {
    throw new Error("Dữ liệu cảnh không hợp lệ hoặc không được hỗ trợ");
  }
  const past = [], future = [];
  const getEntity = id => {
    const entity = state.entities[id];
    if (!entity) throw new Error("Không có đối tượng " + id);
    return entity;
  };
  const childrenOf = parent => Object.keys(state.entities).filter(id => state.entities[id].parent === parent);
  const checkpoint = () => {
    past.push(clone(state));
    if (past.length > 100) past.shift();
    future.length = 0;
  };
  const travel = (from, to) => {
    if (!from.length) return false;
    to.push(clone(state));
    state = from.pop();
    return true;
  };
  const flatten = entity => ({ id: entity.id, name: entity.name, parent: entity.parent, ...clone(entity.components) });

  return {
    add({ id, name = "Đối tượng", parent = null, components = {} } = {}) {
      if (parent !== null) getEntity(parent);
      const entityId = id || "e" + state.next;
      if (state.entities[entityId]) throw new Error("ID đối tượng đã tồn tại: " + entityId);
      checkpoint();
      if (!id) state.next += 1;
      state.entities[entityId] = { id: entityId, name, parent, components: clone(components) };
      return entityId;
    },
    set(id, key, value) {
      getEntity(id);
      checkpoint();
      getEntity(id).components[key] = clone(value);
    },
    rename(id, name) {
      getEntity(id);
      checkpoint();
      getEntity(id).name = String(name);
    },
    reparent(id, parent) {
      getEntity(id);
      if (parent !== null) getEntity(parent);
      for (let current = parent; current !== null; current = getEntity(current).parent) {
        if (current === id) throw new Error("Không thể tạo vòng lặp cha–con");
      }
      checkpoint();
      getEntity(id).parent = parent;
    },
    remove(id) {
      getEntity(id);
      checkpoint();
      const drop = current => {
        childrenOf(current).forEach(drop);
        delete state.entities[current];
      };
      drop(id);
    },
    get: id => flatten(getEntity(id)),
    children: (parent = null) => childrenOf(parent),
    list: (parent = null) => childrenOf(parent).map(id => flatten(getEntity(id))),
    all: () => Object.keys(state.entities).map(id => flatten(getEntity(id))),
    undo: () => travel(past, future),
    redo: () => travel(future, past),
    toJSON: () => clone(state),
    serialize: () => JSON.stringify(state),
  };
}
