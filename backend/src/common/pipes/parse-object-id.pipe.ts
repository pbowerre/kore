import { PipeTransform, Injectable, BadRequestException } from '@nestjs/common';

/**
 * Validates whether a string matches a 24-character hexadecimal MongoDB ObjectId.
 */
export function isValidObjectId(id: unknown): boolean {
  return typeof id === 'string' && /^[0-9a-fA-F]{24}$/.test(id);
}

/**
 * NestJS Pipe to validate and parse MongoDB ObjectId parameters.
 * Throws 400 Bad Request (rather than letting malformed strings reach Prisma as 500).
 */
@Injectable()
export class ParseObjectIdPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    if (!isValidObjectId(value)) {
      throw new BadRequestException(
        `Invalid ObjectId format: "${value}". Expected a 24-character hexadecimal string.`,
      );
    }
    return value;
  }
}
