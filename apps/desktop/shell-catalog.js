const shellCatalog = {
  themes: [
    { id: 'robbyrussell', title: 'Robby Russell', description: 'A short prompt that shows the folder and current branch.', sample: '➜  projects  git:(main)', style: 'robby' },
    { id: 'agnoster', title: 'Agnoster', description: 'Color blocks separate your folder and branch. Use a Powerline font.', sample: '  ~/projects   main  ❯', style: 'agnoster' },
    { id: 'bira', title: 'Bira', description: 'A two-line prompt with your account, folder, and branch.', sample: '╭─ alex at mac in ~/projects\n╰─○', style: 'bira' },
    { id: 'candy', title: 'Candy', description: 'A colorful prompt with your account, folder, and time.', sample: 'alex@mac [~/projects] 10:42 ❯', style: 'candy' },
    { id: 'clean', title: 'Clean', description: 'A quiet prompt with a simple path and branch indicator.', sample: '~/projects (main) $', style: 'clean' },
    { id: 'avit', title: 'Avit', description: 'A two-line prompt that gives your commands extra space.', sample: '~/projects [main]\n❯', style: 'avit' }
  ],
  plugins: [
    { id: 'git', title: 'Git shortcuts', description: 'Adds short commands for common Git tasks.' },
    { id: 'docker', title: 'Docker completion', description: 'Suggests Docker commands and names as you type.' },
    { id: 'npm', title: 'npm shortcuts', description: 'Adds shortcuts and suggestions for npm scripts.' },
    { id: 'brew', title: 'Homebrew shortcuts', description: 'Adds shortcuts for searching and updating Homebrew packages.' },
    { id: 'python', title: 'Python shortcuts', description: 'Adds shortcuts for Python and Python virtual environments.' },
    { id: 'z', title: 'Jump to folders', description: 'Jumps to folders you visit often using a short name.' },
    { id: 'extract', title: 'Unpack archives', description: 'Opens ZIP, TAR, and other archives with one command.' },
    { id: 'macos', title: 'macOS shortcuts', description: 'Adds shortcuts for Finder and other macOS actions.' },
    { id: 'colored-man-pages', title: 'Color help pages', description: 'Makes command help headings and options easier to scan.' }
  ]
};
