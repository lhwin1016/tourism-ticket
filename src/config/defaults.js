// 默认 cookies（自用模式使用）
export const DEFAULT_COOKIES =
  'PHPSESSID=okg91e013gp3ktj8v5v52vt835; ' +
  'X-Access-Token=eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9.eyJleHAiOjE3ODYwNTEzNTUsInVzZXJuYW1lIjoi5ZO85ZO85ZOI5Zi_In0.OwsE8SYyuew3QBXXjMEL3TvqFXte08t1pP2NI97VUd4';

// 自用模式固定 3 名人员（按抢票优先级排序：先抢到的优先，来源 ticks.txt）
export const DEFAULT_USERS = [
  {
    id: '2840465',
    username: '李之昂',
    sex: '1',
    age: '5',
    tel: '15727374767',
    status: '1',
    checkStatus: 'yes',
  },
  {
    id: '2840464',
    username: '周莹莹',
    sex: '2',
    age: '38',
    tel: '15727376826',
    status: '1',
    checkStatus: 'yes',
  },
  {
    id: '2839081',
    username: '李恒',
    sex: '1',
    age: '36',
    tel: '15727374767',
    status: '1',
    checkStatus: 'yes',
  },
];
