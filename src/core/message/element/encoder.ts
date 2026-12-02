import { normalize, type Element, type ElementSource } from './element.ts'

/** One encoder per send. The adapter owns its buffer, element handlers and flush boundaries. */
export abstract class MessageEncoder<Result = unknown> {
  async send(content: ElementSource): Promise<Result> {
    await this.prepare()
    await this.render(normalize(content))
    return this.flush()
  }

  protected prepare(): void | Promise<void> {}
  protected async render(elements: readonly Element[]): Promise<void> {
    for (const element of elements) await this.visit(element)
  }

  protected abstract visit(element: Element): void | Promise<void>
  protected abstract flush(): Result | Promise<Result>
}
