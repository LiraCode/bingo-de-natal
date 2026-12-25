import random
import customtkinter as ctk
from PIL import Image
import textwrap

qtd_sort = 0  # Contador para o número de palavras sorteadas
line_count = 0  # Contador para as linhas de palavras inseridas

def load_words(file_path):
    """Carrega as palavras do arquivo para um dicionário numerado."""
    words = {}
    with open(file_path, 'r', encoding='utf-8') as file:
        for i, line in enumerate(file):
            word = line.strip()
            words[i + 1] = word
    return words

def wrap_text(text, max_width):
    """Função para quebrar o texto caso ultrapasse o limite de largura."""
    wrapped_text = textwrap.fill(text, width=max_width)
    return wrapped_text

def start_draw():
    """Inicia o sorteio de palavras."""
    global qtd_sort, line_count
    if words:
        number = random.choice(list(words.keys()))
        word = words.pop(number)
        qtd_sort += 1
        
        wrapped_word = wrap_text(word, 30)
        
        if line_count == 3:
            sorted_words_list.insert(ctk.END, "\n")  # Adiciona uma quebra de linha
            line_count = 0

        current_word_label.configure(text=wrapped_word)
        
        sorted_words_list.insert(ctk.END, f"{qtd_sort}. {word} - ")
        line_count += 1
    else:
        current_word_label.configure(text="Sorteio completo!")
        draw_button.configure(state=ctk.DISABLED)

# Carrega as palavras do arquivo
words = load_words("assets/dbCha.txt")

# Configura a janela principal
root = ctk.CTk()
root.title("Sorteio de Palavras")
root.attributes("-fullscreen", True)

# Adiciona a logo na parte superior da janela
logo_image = ctk.CTkImage(light_image=Image.open("assets/logo.png"), size=(240, 200))  # Ajuste o tamanho conforme necessário
logo_label = ctk.CTkLabel(root, image=logo_image, text="")
logo_label.pack(side=ctk.TOP, pady=0)
# Fonte para as palavras (usando customtkinter.CTkFont)
main_font = ctk.CTkFont(family="Arial", size=70, weight="bold")
list_font = ctk.CTkFont(family="Arial", size=30)

# Configura o rótulo para mostrar a palavra sorteada
current_word_label = ctk.CTkLabel(root, text="Clique no botão sortear", font=main_font, text_color="blue")
current_word_label.pack(pady=20)

# Botão para sortear a próxima palavra
draw_button = ctk.CTkButton(root, text="Sortear", command=start_draw, font=main_font, fg_color="green", text_color="white")
draw_button.pack(pady=10)

# Botão para sair da tela cheia
exit_button = ctk.CTkButton(root, text="Sair", command=root.destroy, font=list_font, fg_color="red", text_color="white")
exit_button.pack(pady=0)

# Lista para mostrar as palavras sorteadas
sorted_words_list = ctk.CTkTextbox(root, font=list_font, width=1200, height=500)
sorted_words_list.pack(side=ctk.RIGHT, fill=ctk.BOTH, padx=30)

# Inicia o loop da interface gráfica
root.mainloop()
