import { isWebMode } from 'config/mode';
import { webInteger } from '@utils/pipes/web-number.pipe';
import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import {
  ParseFilterPipe,
  ParseIntOrUndefinedPipe,
  ParseStringOrUndefinedPipe,
} from '@utils/pipes';

export interface ISearchQueryParams {
  limit?: number;
  offset?: number;
  orderBy?: string;
  order?: 'ASC' | 'DESC';
  q?: string;
}

// This is a custom decorator that will parse the query parameters
// and return an object with the parsed values
export const SearchQueryParams = createParamDecorator(
  async (
    data: {
      // This is an optional object that will allow you to disable
      // the pagination parameters
      pagination?: boolean;
      // This is an optional object that will allow you to disable
      // the search parameters (q)
      useQ?: boolean;
    } = {
      pagination: true,
      useQ: true,
    },
    ctx: ExecutionContext,
  ) => {
    // Create instances of the pipes to be used later
    const parseIntOrUndefinedPipe = new ParseIntOrUndefinedPipe();
    const parseStringOrUndefinedPipe = new ParseStringOrUndefinedPipe();
    const parseFilterPipe = new ParseFilterPipe();

    const query = ctx.switchToHttp().getRequest().query;

    let output: ISearchQueryParams = {};

    // If the pagination parameter is enabled, parse the pagination parameters
    if (data.pagination) {
      // Le lecteur demande 1 000 relevés à la fois. Ne pas tronquer les
      // paramètres mal formés avec parseInt en mode web.
      const limit =
        isWebMode() && query.limit !== undefined
          ? webInteger(query.limit, 1, 1000)
          : parseIntOrUndefinedPipe.transform(query.limit, {
              type: 'query',
              metatype: Number,
              data: 'limit',
            });

      const offset =
        isWebMode() && query.offset !== undefined
          ? webInteger(query.offset, 0, 2147483647)
          : parseIntOrUndefinedPipe.transform(query.offset, {
              type: 'query',
              metatype: Number,
              data: 'offset',
            });

      const orderBy = parseStringOrUndefinedPipe.transform(query.orderBy, {
        type: 'query',
        metatype: String,
        data: 'orderBy',
      });

      const order = parseStringOrUndefinedPipe.transform(query.order, {
        type: 'query',
        metatype: String,
        data: 'order',
        choices: ['ASC', 'DESC'],
      });

      output = {
        ...output,
        limit: limit || 10,
        offset: offset || 0,
        orderBy: orderBy || 'id',
        order: <any>order || 'DESC',
      };
    }

    // If the search parameter is enabled, parse the search parameter
    if (data.useQ) {
      const q = parseFilterPipe.transform(query.q, {
        type: 'query',
        metatype: String,
        data: 'q',
      });

      output = {
        ...output,
        q,
      };
    }

    return output;
  },
);
