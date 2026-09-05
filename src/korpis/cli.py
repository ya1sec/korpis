import argparse
import json
import os

from .corpora import Library
from .generation import Engine


def main():
    parser = argparse.ArgumentParser(description='Korpis — a local writing desk for Markov cut-ups')
    sub = parser.add_subparsers(dest='command', required=True)
    serve = sub.add_parser('serve', help='Open the browser writing desk')
    serve.add_argument('--port', type=int, default=int(os.environ.get('PORT', '3000')))
    sub.add_parser('recipes', help='List available mixtures')
    generate = sub.add_parser('generate', help='Generate without the browser')
    generate.add_argument('--recipe', default='modernists')
    generate.add_argument('--count', type=int, default=6)
    generate.add_argument('--strategy', choices=['newline', 'sentence'], default='newline')
    generate.add_argument('--state-size', type=int, default=2)
    generate.add_argument('--seed', type=int)
    generate.add_argument('--json', action='store_true')
    args = parser.parse_args()
    try:
        if args.command == 'serve':
            from .web import make_server
            server = make_server(args.port)
            print(f'Korpis is ready at http://127.0.0.1:{server.server_port}', flush=True)
            try:
                server.serve_forever()
            except KeyboardInterrupt:
                pass
            finally:
                server.server_close()
        elif args.command == 'recipes':
            for recipe in Library().recipes.values():
                print(f"{recipe['id']:30} {recipe['name']}")
        else:
            result = Engine().generate(args.recipe, args.count, args.strategy, args.state_size, args.seed)
            print(json.dumps(result, indent=2) if args.json else '\n\n'.join(result['lines']))
            if not result['lines']:
                parser.exit(2, result['message'] + '\n')
    except (ValueError, OSError) as error:
        parser.exit(2, str(error) + '\n')
