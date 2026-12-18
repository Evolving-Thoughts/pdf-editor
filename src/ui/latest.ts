/** What a callback made once reads when it runs: the value of the last render, set in an effect. */
export class Latest<T> {
  value: T
  constructor(value: T) { this.value = value }
  set(value: T) { this.value = value }
}
