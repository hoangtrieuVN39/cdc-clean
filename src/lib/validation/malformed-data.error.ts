export class MalformedDataError extends Error {
    field: string

    constructor(field: string, message = `Malformed data at "${field}"`) {
        super(message)
        this.name = 'MalformedDataError'
        this.field = field
    }
}